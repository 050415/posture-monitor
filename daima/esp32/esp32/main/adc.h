#ifndef __ADC_H
#define __ADC_H

#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "esp_adc/adc_oneshot.h"
#include "esp_adc/adc_cali.h"
#include "esp_adc/adc_cali_scheme.h"
#include "esp_log.h"

/* 7路压电传感器管脚与通道对应关系 (针对 ESP32-WROVER-E) */
#define SENSOR_1_CHAN    ADC_CHANNEL_0   /* GPIO36 (SENSOR_VP) - ADC1 */
#define SENSOR_2_CHAN    ADC_CHANNEL_3   /* GPIO39 (SENSOR_VN) - ADC1 */
#define SENSOR_3_CHAN    ADC_CHANNEL_6   /* GPIO34 - ADC1 */
#define SENSOR_4_CHAN    ADC_CHANNEL_7   /* GPIO35 - ADC1 */
#define SENSOR_5_CHAN    ADC_CHANNEL_4   /* GPIO32 - ADC1 */
#define SENSOR_6_CHAN    ADC_CHANNEL_5   /* GPIO33 - ADC1 */
#define SENSOR_7_CHAN    ADC_CHANNEL_8   /* GPIO25 - ADC2 */

/* 函数声明 */
void smart_vest_adc_init(void);

/* 优化 A: 直接返回校准后的电压值 (单位: mV) */
int get_sensor_voltage(adc_unit_t unit, adc_channel_t chan);

/* 优化 B: 独立的高频定时采样任务 */
void smart_vest_sampling_task(void *arg);

#endif