#include "adc.h"

static const char *TAG = "SMART_VEST_ADC";

/* 定义两个 ADC 单元的句柄 */
adc_oneshot_unit_handle_t adc1_handle = NULL;
adc_oneshot_unit_handle_t adc2_handle = NULL;

/* 优化 A: 定义校准句柄与状态 */
adc_cali_handle_t adc1_cali_handle = NULL;
adc_cali_handle_t adc2_cali_handle = NULL;
bool do_calibration1 = false;
bool do_calibration2 = false;

/**
 * @brief 内部函数：初始化 ADC 校准 (ESP32 适用 Line Fitting 方案)
 */
static bool vest_adc_calibration_init(adc_unit_t unit, adc_atten_t atten, adc_cali_handle_t *out_handle)
{
    adc_cali_handle_t handle = NULL;
    esp_err_t ret = ESP_FAIL;
    bool calibrated = false;

#if ADC_CALI_SCHEME_LINE_FITTING_SUPPORTED
    adc_cali_line_fitting_config_t cali_config = {
        .unit_id = unit,
        .atten = atten,
        .bitwidth = ADC_BITWIDTH_12,
    };
    ret = adc_cali_create_scheme_line_fitting(&cali_config, &handle);
    if (ret == ESP_OK) {
        calibrated = true;
        ESP_LOGI(TAG, "ADC%d Calibration Success", unit + 1);
    }
#endif

    *out_handle = handle;
    if (ret != ESP_OK) {
        ESP_LOGW(TAG, "ADC%d Calibration Failed or Not Supported", unit + 1);
    }
    return calibrated;
}

void smart_vest_adc_init(void)
{
    // 1. 初始化 ADC1 和 ADC2 单元
    adc_oneshot_unit_init_cfg_t init_config1 = {
        .unit_id = ADC_UNIT_1,
        .ulp_mode = ADC_ULP_MODE_DISABLE,
    };
    ESP_ERROR_CHECK(adc_oneshot_new_unit(&init_config1, &adc1_handle));

    adc_oneshot_unit_init_cfg_t init_config2 = {
        .unit_id = ADC_UNIT_2,
        .ulp_mode = ADC_ULP_MODE_DISABLE,
    };
    ESP_ERROR_CHECK(adc_oneshot_new_unit(&init_config2, &adc2_handle));

    // 2. 通用通道配置 (11dB 对应 0~3.1V 量程)
    adc_oneshot_chan_cfg_t config = {
        .atten = ADC_ATTEN_DB_12, 
        .bitwidth = ADC_BITWIDTH_12,
    };

    // 3. 配置 ADC1 的 6 个通道
    adc_channel_t adc1_chans[] = {SENSOR_1_CHAN, SENSOR_2_CHAN, SENSOR_3_CHAN, SENSOR_4_CHAN, SENSOR_5_CHAN, SENSOR_6_CHAN};
    for (int i = 0; i < 6; i++) {
        ESP_ERROR_CHECK(adc_oneshot_config_channel(adc1_handle, adc1_chans[i], &config));
    }

    // 4. 配置 ADC2 的第 7 路通道
    ESP_ERROR_CHECK(adc_oneshot_config_channel(adc2_handle, SENSOR_7_CHAN, &config));

    // 5. 初始化硬件校准 (优化 A)
    do_calibration1 = vest_adc_calibration_init(ADC_UNIT_1, ADC_ATTEN_DB_12, &adc1_cali_handle);
    do_calibration2 = vest_adc_calibration_init(ADC_UNIT_2, ADC_ATTEN_DB_12, &adc2_cali_handle);

    ESP_LOGI(TAG, "All 7-channel ADCs initialized successfully with calibration.");
}

/**
 * @brief 优化 A: 获取经过硬件校准的真实电压值
 * @return 电压值 (单位: mV)
 */
int get_sensor_voltage(adc_unit_t unit, adc_channel_t chan)
{
    int raw_out = 0;
    int voltage = 0;
    
    adc_oneshot_unit_handle_t handle = (unit == ADC_UNIT_1) ? adc1_handle : adc2_handle;
    adc_cali_handle_t cali_handle = (unit == ADC_UNIT_1) ? adc1_cali_handle : adc2_cali_handle;
    bool do_cali = (unit == ADC_UNIT_1) ? do_calibration1 : do_calibration2;

    // 1. 读取原始 Raw 值
    ESP_ERROR_CHECK(adc_oneshot_read(handle, chan, &raw_out));

    // 2. 转换为精准的 mV 值
    if (do_cali) {
        ESP_ERROR_CHECK(adc_cali_raw_to_voltage(cali_handle, raw_out, &voltage));
    } else {
        // 如果校准失败，做简单的线性映射 (11dB 满量程约 3100mV)
        voltage = raw_out * 3100 / 4095;
    }
    
    return voltage;
}

/**
 * @brief 优化 B: 确定性周期的独立采样任务 (当前未使用，主循环已内联采集)
 * @note  此函数保留为参考。如需将采集拆分到独立任务，可在此基础上扩展。
 *        主循环中的采集已改用 vTaskDelayUntil 保证确定性时基。
 */
void smart_vest_sampling_task(void *arg)
{
    // 设定你的目标采样率，例如 100Hz (10ms 周期间隔)
    const TickType_t xFrequency = pdMS_TO_TICKS(10); 
    TickType_t xLastWakeTime = xTaskGetTickCount();

    adc_channel_t adc1_chans[] = {SENSOR_1_CHAN, SENSOR_2_CHAN, SENSOR_3_CHAN, SENSOR_4_CHAN, SENSOR_5_CHAN, SENSOR_6_CHAN};
    int sensor_mv[7] = {0};

    while (1) {
        // 1. 快速遍历采集 7 路传感器的电压 (mV)
        for (int i = 0; i < 6; i++) {
            sensor_mv[i] = get_sensor_voltage(ADC_UNIT_1, adc1_chans[i]);
        }
        sensor_mv[6] = get_sensor_voltage(ADC_UNIT_2, SENSOR_7_CHAN);

        // 2. 在这里可以加入软件滤波 (如卡尔曼滤波、滑动平均等)
        // posture_filter_process(sensor_mv);

        // 3. 通过蓝牙发送数据
        // ble_send_data(sensor_mv);

        // 4. 绝对精准延时，挂起任务让出 CPU，保证下一次精准在 10ms 后唤醒采样
        vTaskDelayUntil(&xLastWakeTime, xFrequency);
    }
}