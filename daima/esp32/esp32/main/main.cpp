#include <stdio.h>
#include <string.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "freertos/semphr.h"
#include "nvs_flash.h"

// C/C++ 混编：C语言的头文件必须放在 extern "C" 里面
extern "C" {
    #include "adc.h"
    #include "ble_server.h"
    #include "i2c_config.h"
    #include "i2c_mpu6050.h"
    #include "esp_adc/adc_oneshot.h"
}

// 引入 TFLite Micro 和生成的模型头文件
#include "posture_model_data.h" 
#include "tensorflow/lite/micro/micro_mutable_op_resolver.h"
#include "tensorflow/lite/micro/micro_interpreter.h"
#include "tensorflow/lite/micro/system_setup.h"
#include "tensorflow/lite/schema/schema_generated.h"

// 硬件管脚宏定义
#define I2C_MASTER_SCL_IO           GPIO_NUM_14
#define I2C_MASTER_SDA_IO           GPIO_NUM_4
#define I2C_MASTER_NUM              I2C_NUM_0
#define I2C_MASTER_FREQ_HZ          400000

// 声明外部 ADC 句柄
extern "C" adc_oneshot_unit_handle_t adc1_handle;
extern "C" adc_oneshot_unit_handle_t adc2_handle;

// ==========================================
// 1. 环形缓冲区与数据保护
// ==========================================
#define WINDOW_SIZE 40
#define NUM_CHANNELS 13

// 【修复 P1】双缓冲：写入缓冲 A/B 交替使用，推理时切换到已满的那份
float sensor_buffer_a[WINDOW_SIZE][NUM_CHANNELS];
float sensor_buffer_b[WINDOW_SIZE][NUM_CHANNELS];
float (*write_buf)[NUM_CHANNELS] = sensor_buffer_a;   // 当前写入缓冲
float (*infer_buf)[NUM_CHANNELS] = nullptr;            // 当前推理缓冲
int window_index = 0;
bool is_buffer_full = false;

// 【修复 P1】互斥锁保护缓冲区切换
SemaphoreHandle_t buffer_mutex = nullptr;

// 蓝牙发送序列号
static uint32_t ble_seq_num = 0;

// 【修复 P1+P3】时间滞回防误报相关
#define ABNORMAL_CONFIRM_FRAMES  30   // 连续30帧异常才确认报警 (30×100ms=3秒)
#define NORMAL_RESET_FRAMES       3   // 连续3帧正常才解除报警

static int abnormal_counter = 0;     // 异常帧连续计数器
static int normal_counter = 0;       // 正常帧连续计数器
static bool is_alert_active = false; // 当前是否处于报警状态
static int current_alert_posture = -1; // 当前报警的体态ID

// 将模型输出的 ID 映射为英文字符串
const char* get_posture_name(int posture_id) {
    switch(posture_id) {
        case 0: return "head_forward";
        case 1: return "hunchback";
        case 2: return "lateral_bias";
        case 3: return "normal";
        case 4: return "uneven_shoulders";
        default: return "unknown";
    }
}

// 判断是否为异常体态
bool is_abnormal_posture(int posture_id) {
    return (posture_id >= 0 && posture_id <= 2) || posture_id == 4;
    // 0=head_forward, 1=hunchback, 2=lateral_bias, 4=uneven_shoulders 都是异常
}

// 将数据塞入写入缓冲并进行归一化
void feed_data_to_buffer(float* raw_13_data) {
    for(int i = 0; i < NUM_CHANNELS; i++) {
        write_buf[window_index][i] = (raw_13_data[i] - posture_scaler_mean[i]) / posture_scaler_scale[i];
    }
    
    window_index++;
    if (window_index >= WINDOW_SIZE) {
        window_index = 0;
        is_buffer_full = true; 
    }
}

// ==========================================
// 2. AI 模型推理
// ==========================================
constexpr int kTensorArenaSize = 16 * 1024; // 16KB 内存池
uint8_t tensor_arena[kTensorArenaSize];

const tflite::Model* model = nullptr;
tflite::MicroInterpreter* interpreter = nullptr;
TfLiteTensor* input = nullptr;
TfLiteTensor* output = nullptr;

void init_ai_model() {
    tflite::InitializeTarget();
    model = tflite::GetModel(posture_model_quant_tflite);

    // 【修复 P2】去重：实际11个不重复算子
    static tflite::MicroMutableOpResolver<11> resolver; 
    
    resolver.AddConv2D();
    resolver.AddMaxPool2D();
    resolver.AddFullyConnected();
    resolver.AddReshape();
    resolver.AddSoftmax();
    resolver.AddExpandDims();
    resolver.AddSqueeze();
    resolver.AddShape();
    resolver.AddStridedSlice(); 
    resolver.AddPack();
    resolver.AddConcatenation();

    static tflite::MicroInterpreter static_interpreter(model, resolver, tensor_arena, kTensorArenaSize);
    interpreter = &static_interpreter;

    interpreter->AllocateTensors();
    input = interpreter->input(0);
    output = interpreter->output(0);
}

int run_inference(float (*buf)[NUM_CHANNELS]) {
    float input_scale = input->params.scale;
    int input_zero_point = input->params.zero_point;

    int tensor_idx = 0;
    for (int i = 0; i < WINDOW_SIZE; i++) {
        for (int j = 0; j < NUM_CHANNELS; j++) {
            float val = buf[i][j];
            input->data.int8[tensor_idx++] = (int8_t)(val / input_scale + input_zero_point);
        }
    }

    interpreter->Invoke();

    int max_idx = 0;
    int8_t max_val = output->data.int8[0];
    for (int i = 1; i < 5; i++) { 
        if (output->data.int8[i] > max_val) {
            max_val = output->data.int8[i];
            max_idx = i;
        }
    }
    return max_idx;
}

// ==========================================
// 3. 主程序入口
// ==========================================
extern "C" void app_main(void) 
{
    // 1. 初始化 NVS
    esp_err_t ret = nvs_flash_init();
    if (ret == ESP_ERR_NVS_NO_FREE_PAGES || ret == ESP_ERR_NVS_NEW_VERSION_FOUND) {
        ESP_ERROR_CHECK(nvs_flash_erase());
        ret = nvs_flash_init();
    }
    ESP_ERROR_CHECK(ret);

    // 2. 初始化硬件外设
    smart_vest_adc_init();      
    smart_vest_ble_init();      
    ESP_ERROR_CHECK(i2c_master_init(I2C_MASTER_NUM, I2C_MASTER_FREQ_HZ, I2C_MASTER_SCL_IO, I2C_MASTER_SDA_IO));
    i2c_mpu6050_init(I2C_MASTER_NUM);

    // 3. 初始化神经网络
    init_ai_model();

    // 4. 创建互斥锁
    buffer_mutex = xSemaphoreCreateMutex();

    int16_t accel_data[3];
    int16_t gyro_data[3];
    int raw_out = 0; 

    // 【修复 P2】确定性时基：记录上次唤醒时间
    TickType_t xLastWakeTime = xTaskGetTickCount();
    const TickType_t xFrequency = pdMS_TO_TICKS(10); // 100Hz 采样

    while (1) {
        // --- 提取真实的硬件数据 ---
        ESP_ERROR_CHECK(adc_oneshot_read(adc1_handle, SENSOR_1_CHAN, &raw_out)); float s1 = (float)raw_out;
        ESP_ERROR_CHECK(adc_oneshot_read(adc1_handle, SENSOR_2_CHAN, &raw_out)); float s2 = (float)raw_out;
        ESP_ERROR_CHECK(adc_oneshot_read(adc1_handle, SENSOR_3_CHAN, &raw_out)); float s3 = (float)raw_out;
        ESP_ERROR_CHECK(adc_oneshot_read(adc1_handle, SENSOR_4_CHAN, &raw_out)); float s4 = (float)raw_out;
        ESP_ERROR_CHECK(adc_oneshot_read(adc1_handle, SENSOR_5_CHAN, &raw_out)); float s5 = (float)raw_out;
        ESP_ERROR_CHECK(adc_oneshot_read(adc1_handle, SENSOR_6_CHAN, &raw_out)); float s6 = (float)raw_out;
        ESP_ERROR_CHECK(adc_oneshot_read(adc2_handle, SENSOR_7_CHAN, &raw_out)); float s7 = (float)raw_out;
        
        i2c_mpu6050_get_accel_gyro(I2C_MASTER_NUM, accel_data, gyro_data);

        float current_raw_data[13] = {
            s1, s2, s3, s4, s5, s6, s7, 
            (float)accel_data[0], (float)accel_data[1], (float)accel_data[2], 
            (float)gyro_data[0], (float)gyro_data[1], (float)gyro_data[2]
        };

        // --- 塞入缓冲区（受互斥锁保护） ---
        if (xSemaphoreTake(buffer_mutex, pdMS_TO_TICKS(5)) == pdTRUE) {
            feed_data_to_buffer(current_raw_data);
            xSemaphoreGive(buffer_mutex);
        }

        // --- 满 40 帧则触发推理 ---
        if (is_buffer_full) {
            // 【修复 P1】双缓冲切换：锁定写入缓冲，将已满缓冲交给推理
            if (xSemaphoreTake(buffer_mutex, pdMS_TO_TICKS(10)) == pdTRUE) {
                // 交换写入和推理缓冲指针
                float (*tmp)[NUM_CHANNELS] = write_buf;
                write_buf = infer_buf;
                infer_buf = tmp;
                is_buffer_full = false;
                xSemaphoreGive(buffer_mutex);
            }

            if (infer_buf != nullptr) {
                int posture_idx = run_inference(infer_buf);
                
                ble_seq_num++;
                const char* posture_msg = get_posture_name(posture_idx);
                float current_piezo_v = (s1 / 4095.0) * 3.3;

                printf(">> AI: %s (ID:%d), V:%.4f <<\n", posture_msg, posture_idx, current_piezo_v);

                // 【修复 P1+P3】时间滞回防误报算法
                if (is_abnormal_posture(posture_idx)) {
                    normal_counter = 0; // 重置正常计数器
                    abnormal_counter++;
                    
                    if (!is_alert_active && abnormal_counter >= ABNORMAL_CONFIRM_FRAMES) {
                        // 连续30帧(3秒)异常 → 确认报警
                        is_alert_active = true;
                        current_alert_posture = posture_idx;
                        ble_trigger_buzzer(); // 触发蜂鸣器
                        printf(">> ALERT: abnormal posture confirmed for 3s, buzzer ON <<\n");
                    }
                } else {
                    // 体态正常
                    abnormal_counter = 0; // 重置异常计数器
                    
                    if (is_alert_active) {
                        normal_counter++;
                        if (normal_counter >= NORMAL_RESET_FRAMES) {
                            // 连续3帧正常 → 解除报警
                            is_alert_active = false;
                            current_alert_posture = -1;
                            ble_stop_buzzer(); // 立即关闭蜂鸣器
                            printf(">> ALERT CLEARED: posture normal, buzzer OFF <<\n");
                        }
                    }
                }

                // 蓝牙上报（无论是否报警都持续上报状态）
                if (ble_is_connected_and_ready()) {
                    ble_send_posture_json(ble_seq_num, posture_idx, posture_msg, current_piezo_v);
                }
            }
        }

        // 【修复 P2】确定性精准延时
        vTaskDelayUntil(&xLastWakeTime, xFrequency);
    }
}
