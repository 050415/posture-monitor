import tensorflow as tf
from tensorflow.keras import layers, models
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import StandardScaler, LabelEncoder
from sklearn.metrics import classification_report, confusion_matrix
import pandas as pd
import numpy as np
import json

# ==========================================
# 1. 读取与预处理数据
# ==========================================
print("正在读取数据集...")
df = pd.read_csv("vest_dataset.csv")

# 剔除第0列(timestamp)和第1列(seq)，提取第2到倒数第2列的13个通道数据
X_raw = df.iloc[:, 2:-1].values 

# 提取最后一列作为标签
y_text = df.iloc[:, -1].values

# 标签编码 (将字符串转换为 0-4 的整数)
label_encoder = LabelEncoder()
y_encoded = label_encoder.fit_transform(y_text)

# 打印映射关系，方便在 C++ 端写 switch-case
label_map = {int(k): v for k, v in zip(label_encoder.transform(label_encoder.classes_), label_encoder.classes_)}
print(f"标签映射关系: {label_map}")

# 数据标准化 (Z-score 归一化)
scaler = StandardScaler()
X_scaled = scaler.fit_transform(X_raw)

# 导出缩放参数，供单片机 C++ 代码使用
scaler_params = {
    "mean": scaler.mean_.tolist(),
    "scale": scaler.scale_.tolist()
}
with open("scaler_params.json", "w") as f:
    json.dump(scaler_params, f)
print("归一化参数已保存至 scaler_params.json")


# ==========================================
# 2. 构建滑动窗口 (Window Size = 40, Step = 20)
# ==========================================
WINDOW_SIZE = 40
STEP = 20
X_windows, y_windows = [], []

for i in range(0, len(X_scaled) - WINDOW_SIZE, STEP):
    window = X_scaled[i:i+WINDOW_SIZE]
    
    # 如果窗口内包含不同的标签，则跳过（防止交界处污染）
    if len(np.unique(y_encoded[i:i+WINDOW_SIZE])) == 1:
        X_windows.append(window)
        y_windows.append(y_encoded[i])

X_windows = np.array(X_windows)
y_windows = np.array(y_windows)

print(f"成功构建滑动窗口，样本总数: {len(X_windows)}, 输入形状: {X_windows.shape}")

# 【修复】分层抽样：保证训练集和测试集的标签分布一致
X_train, X_test, y_train, y_test = train_test_split(
    X_windows, y_windows, test_size=0.2, random_state=42, stratify=y_windows
)

# 打印训练集/测试集的标签分布
print(f"\n训练集标签分布: {dict(zip(*np.unique(y_train, return_counts=True)))}")
print(f"测试集标签分布: {dict(zip(*np.unique(y_test, return_counts=True)))}")


# ==========================================
# 3. 搭建并训练 1D-CNN 网络 (加入正则化)
# ==========================================
model = models.Sequential([
    layers.Input(shape=(WINDOW_SIZE, 13)),  # 40个时间点，13个通道

    # 第1层卷积块
    layers.Conv1D(32, kernel_size=3, activation='relu', padding='same'),
    layers.BatchNormalization(),
    layers.MaxPooling1D(pool_size=2),
    layers.Dropout(0.2),

    # 第2层卷积块
    layers.Conv1D(64, kernel_size=3, activation='relu', padding='same'),
    layers.BatchNormalization(),
    layers.Dropout(0.2),

    layers.Flatten(),

    # 全连接层
    layers.Dense(32, activation='relu'),
    layers.Dropout(0.3),

    layers.Dense(5, activation='softmax')  # 5分类输出
])

model.compile(optimizer='adam', loss='sparse_categorical_crossentropy', metrics=['accuracy'])

model.summary()

print("\n开始训练模型...")
history = model.fit(
    X_train, y_train,
    epochs=20,
    batch_size=32,
    validation_data=(X_test, y_test),
    verbose=1
)


# ==========================================
# 4. 模型评估：混淆矩阵 + 分类报告
# ==========================================
print("\n" + "="*50)
print("模型评估结果")
print("="*50)

# 在测试集上评估
test_loss, test_acc = model.evaluate(X_test, y_test, verbose=0)
print(f"\n测试集 Loss: {test_loss:.4f}")
print(f"测试集 Accuracy: {test_acc:.4f}")

# 预测
y_pred = model.predict(X_test, verbose=0)
y_pred_classes = np.argmax(y_pred, axis=1)

# 分类报告
class_names = [label_map[i] for i in range(len(label_map))]
print(f"\n分类报告:\n")
print(classification_report(y_test, y_pred_classes, target_names=class_names))

# 混淆矩阵
cm = confusion_matrix(y_test, y_pred_classes)
print(f"混淆矩阵:\n")
print(cm)

# 各类准确率
print(f"\n各类别识别准确率:")
for i, name in class_names.items():
    row_sum = cm[i].sum()
    if row_sum > 0:
        acc = cm[i][i] / row_sum
        print(f"  {name}: {acc:.4f} ({cm[i][i]}/{row_sum})")


# ==========================================
# 5. 转换为 TFLite 并进行 INT8 全量化
# ==========================================
print("\n" + "="*50)
print("正在进行 INT8 量化转换...")
print("="*50)

def representative_data_gen():
    for input_value in tf.data.Dataset.from_tensor_slices(X_train).batch(1).take(150):
        yield [tf.cast(input_value, tf.float32)]

converter = tf.lite.TFLiteConverter.from_keras_model(model)
converter.optimizations = [tf.lite.Optimize.DEFAULT]
converter.representative_dataset = representative_data_gen

converter.target_spec.supported_ops = [tf.lite.OpsSet.TFLITE_BUILTINS_INT8]
converter.inference_input_type = tf.int8
converter.inference_output_type = tf.int8

tflite_model_int8 = converter.convert()

with open("posture_model_quant.tflite", "wb") as f:
    f.write(tflite_model_int8)

print(f"INT8全量化模型已生成: posture_model_quant.tflite ({len(tflite_model_int8)} 字节)")

# 验证量化后模型的精度
print("\n正在验证量化后模型精度...")
interpreter = tf.lite.Interpreter(model_content=tflite_model_int8)
interpreter.allocate_tensors()

input_details = interpreter.get_input_details()
output_details = interpreter.get_output_details()

correct = 0
total = len(X_test)
for i in range(total):
    input_data = np.expand_dims(X_test[i], axis=0).astype(np.float32)
    
    # 量化输入
    input_scale = input_details[0]['quantization'][0]
    input_zero_point = input_details[0]['quantization'][1]
    input_quantized = (input_data / input_scale + input_zero_point).astype(np.int8)
    
    interpreter.set_tensor(input_details[0]['index'], input_quantized)
    interpreter.invoke()
    
    output_data = interpreter.get_tensor(output_details[0]['index'])
    pred = np.argmax(output_data)
    if pred == y_test[i]:
        correct += 1

quant_acc = correct / total
print(f"量化后模型测试集准确率: {quant_acc:.4f} ({correct}/{total})")
print(f"量化前后精度损失: {test_acc - quant_acc:.4f}")
