import os
import json

# 定义输入和输出文件名
INPUT_MODEL = "posture_model_quant.tflite"
INPUT_SCALER = "scaler_params.json"  # 新增：引入归一化参数文件
OUTPUT_FILE = "posture_model_data.h"

def convert_to_c_header():
    if not os.path.exists(INPUT_MODEL):
        print(f"找不到模型文件: {INPUT_MODEL}，请检查是否已成功生成！")
        return
        
    if not os.path.exists(INPUT_SCALER):
        print(f"找不到归一化参数文件: {INPUT_SCALER}，请确保在训练时已导出！")
        return

    # 1. 读取模型二进制数据
    with open(INPUT_MODEL, "rb") as f:
        model_data = f.read()

    # 2. 读取 JSON 归一化参数
    with open(INPUT_SCALER, "r") as f:
        scaler_data = json.load(f)
    mean_list = scaler_data["mean"]
    scale_list = scaler_data["scale"]

    # 3. 写入 C 头文件
    with open(OUTPUT_FILE, "w", encoding='utf-8') as f:
        f.write("#ifndef POSTURE_MODEL_DATA_H\n")
        f.write("#define POSTURE_MODEL_DATA_H\n\n")
        
        # --- 写入模型数组 ---
        f.write("// ==========================================\n")
        f.write("// 1. TFLite INT8 量化模型数据\n")
        f.write("// ==========================================\n")
        # 加上 align 属性，提升单片机读取效率 (对于 Cortex-M / Xtensa 很有用)
        f.write("const unsigned char posture_model_quant_tflite[] __attribute__((aligned(4))) = {\n")
        
        hex_data = [f"0x{b:02x}" for b in model_data]
        for i in range(0, len(hex_data), 12):
            line = ", ".join(hex_data[i:i+12])
            f.write(f"  {line},\n")
            
        f.write("};\n\n")
        f.write(f"const unsigned int posture_model_quant_tflite_len = {len(model_data)};\n\n")

        # --- 写入归一化参数数组 ---
        f.write("// ==========================================\n")
        f.write("// 2. 数据归一化参数 (Standard Scaler)\n")
        f.write("// 顺序: ADC_1~7, ACC_X~Z, GYRO_X~Z\n")
        f.write("// ==========================================\n")
        
        # 写入 Mean (均值)
        f.write("const float posture_scaler_mean[13] = {\n    ")
        mean_str = ", ".join([f"{val:.6f}f" for val in mean_list])
        f.write(f"{mean_str}\n")
        f.write("};\n\n")

        # 写入 Scale (缩放比例)
        f.write("const float posture_scaler_scale[13] = {\n    ")
        scale_str = ", ".join([f"{val:.6f}f" for val in scale_list])
        f.write(f"{scale_str}\n")
        f.write("};\n\n")

        f.write("#endif // POSTURE_MODEL_DATA_H\n")

    print(f"转换成功！已生成 {OUTPUT_FILE}。")
    print(f" - 模型大小: {len(model_data)} 字节")
    print(f" - 归一化通道数: {len(mean_list)}")

if __name__ == "__main__":
    convert_to_c_header()