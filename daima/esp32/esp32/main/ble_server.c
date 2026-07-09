#include "ble_server.h"
#include <string.h>
#include <stdio.h>
#include "esp_log.h"
#include "esp_bt.h"
#include "esp_gap_ble_api.h"
#include "esp_gatts_api.h"
#include "esp_bt_main.h"
#include "esp_gatt_common_api.h"
#include "driver/gpio.h"
#include "freertos/FreeRTOS.h" // 【新增】引入 FreeRTOS 核心
#include "freertos/task.h"     // 【新增】引入任务调度

#define GATTS_TABLE_TAG "BLE_SERVER"
#define SAMPLE_DEVICE_NAME "ALIENTEK" /* 你的背心蓝牙名称 */
#define ESP_APP_ID 0x55
#define SVC_INST_ID 0

/* 定义蜂鸣器控制管脚 */
#define BUZZER_PIN GPIO_NUM_13

static uint16_t vest_handle_table[HRS_IDX_NB];
static esp_gatt_if_t vest_gatts_if = ESP_GATT_IF_NONE;
static uint16_t vest_conn_id = 0;
static bool is_connected = false;
static bool is_notify_enabled = false;

/* 蜂鸣器运行状态锁，防止连按导致重复创建任务 */
static bool is_buzzer_running = false; 

/* UUID 配置 */
static uint8_t service_uuid[16] = {0xfb, 0x34, 0x9b, 0x5f, 0x80, 0x00, 0x00, 0x80, 0x00, 0x10, 0x00, 0x00, 0xFF, 0x00, 0x00, 0x00,};
static esp_ble_adv_data_t adv_data = {
    .set_scan_rsp = false,
    .include_name = true,
    .include_txpower = true,
    .min_interval = 0x0006,
    .max_interval = 0x0010,
    .appearance = 0x00,
    .service_uuid_len = sizeof(service_uuid),
    .p_service_uuid = service_uuid,
    .flag = (ESP_BLE_ADV_FLAG_GEN_DISC | ESP_BLE_ADV_FLAG_BREDR_NOT_SPT),
};

static esp_ble_adv_params_t adv_params = {
    .adv_int_min = 0x20,
    .adv_int_max = 0x40,
    .adv_type = ADV_TYPE_IND,
    .own_addr_type = BLE_ADDR_TYPE_PUBLIC,
    .channel_map = ADV_CHNL_ALL,
    .adv_filter_policy = ADV_FILTER_ALLOW_SCAN_ANY_CON_ANY,
};

/* Service & Characteristics */
static const uint16_t GATTS_SERVICE_UUID_TEST = 0x00FF;
static const uint16_t GATTS_CHAR_UUID_CMD = 0xFF01;    // 接收命令
static const uint16_t GATTS_CHAR_UUID_SENSOR = 0xFF02; // 发送数据

static const uint16_t primary_service_uuid = ESP_GATT_UUID_PRI_SERVICE;
static const uint16_t character_declaration_uuid = ESP_GATT_UUID_CHAR_DECLARE;
static const uint16_t character_client_config_uuid = ESP_GATT_UUID_CHAR_CLIENT_CONFIG;
static const uint8_t char_prop_read_notify = ESP_GATT_CHAR_PROP_BIT_READ | ESP_GATT_CHAR_PROP_BIT_NOTIFY;
static const uint8_t char_prop_read_write_notify = ESP_GATT_CHAR_PROP_BIT_WRITE | ESP_GATT_CHAR_PROP_BIT_READ | ESP_GATT_CHAR_PROP_BIT_NOTIFY;
static const uint8_t desc_ccc[2] = {0x00, 0x00};
static const uint8_t char_val[1] = {0x00};

/* 属性表构建 */
static const esp_gatts_attr_db_t gatt_db[HRS_IDX_NB] = {
    [IDX_SVC] = {{ESP_GATT_AUTO_RSP}, {ESP_UUID_LEN_16, (uint8_t *)&primary_service_uuid, ESP_GATT_PERM_READ, sizeof(uint16_t), sizeof(GATTS_SERVICE_UUID_TEST), (uint8_t *)&GATTS_SERVICE_UUID_TEST}},
    
    [IDX_CHAR_CMD] = {{ESP_GATT_AUTO_RSP}, {ESP_UUID_LEN_16, (uint8_t *)&character_declaration_uuid, ESP_GATT_PERM_READ, sizeof(uint8_t), sizeof(uint8_t), (uint8_t *)&char_prop_read_write_notify}},
    [IDX_CHAR_VAL_CMD] = {{ESP_GATT_AUTO_RSP}, {ESP_UUID_LEN_16, (uint8_t *)&GATTS_CHAR_UUID_CMD, ESP_GATT_PERM_READ | ESP_GATT_PERM_WRITE, 500, sizeof(char_val), (uint8_t *)char_val}},
    
    [IDX_CHAR_SENSOR] = {{ESP_GATT_AUTO_RSP}, {ESP_UUID_LEN_16, (uint8_t *)&character_declaration_uuid, ESP_GATT_PERM_READ, sizeof(uint8_t), sizeof(uint8_t), (uint8_t *)&char_prop_read_notify}},
    [IDX_CHAR_VAL_SENSOR] = {{ESP_GATT_AUTO_RSP}, {ESP_UUID_LEN_16, (uint8_t *)&GATTS_CHAR_UUID_SENSOR, ESP_GATT_PERM_READ, 500, sizeof(char_val), (uint8_t *)char_val}},
    [IDX_CHAR_CFG_SENSOR] = {{ESP_GATT_AUTO_RSP}, {ESP_UUID_LEN_16, (uint8_t *)&character_client_config_uuid, ESP_GATT_PERM_READ | ESP_GATT_PERM_WRITE, sizeof(uint16_t), sizeof(desc_ccc), (uint8_t *)desc_ccc}},
};

/* ==========================================
 * 蜂鸣器异步控制任务 (核心改动)
 * ========================================== */
static void buzzer_auto_off_task(void *pvParameters) {
    is_buzzer_running = true; // 上锁
    
    ESP_LOGI(GATTS_TABLE_TAG, "Buzzer Task Started: Pin 13 HIGH");
    gpio_set_level(BUZZER_PIN, 1); // 开启蜂鸣器
    
    // 延时 3000 毫秒 (3秒)，分10段检查以支持强制静音提前退出
    for (int i = 0; i < 10; i++) {
        vTaskDelay(pdMS_TO_TICKS(300));
        if (!is_buzzer_running) break; // 被强制静音，提前退出
    }
    
    ESP_LOGI(GATTS_TABLE_TAG, "Buzzer Task Ended: Pin 13 LOW");
    gpio_set_level(BUZZER_PIN, 0); // 关闭蜂鸣器
    
    is_buzzer_running = false; // 解锁
    
    // 任务完成后必须自我销毁，释放内存
    vTaskDelete(NULL); 
}

/* 暴露给外部的数据发送接口 */
bool ble_is_connected_and_ready(void) {
    return (is_connected && is_notify_enabled);
}

/* 姿态 JSON 格式打包上报 */
void ble_send_posture_json(uint32_t seq, int posture_id, const char* msg, float piezo_v) {
    if (ble_is_connected_and_ready()) {
        char json_buffer[128]; 
        
        int len = snprintf(json_buffer, sizeof(json_buffer), 
            "{\"seq\":%lu,\"posture\":%d,\"msg\":\"%s\",\"piezo_v\":%.4f}", 
            seq, posture_id, msg, piezo_v);

        if (len > 0 && len < sizeof(json_buffer)) {
            esp_ble_gatts_send_indicate(vest_gatts_if, vest_conn_id, 
                                        vest_handle_table[IDX_CHAR_VAL_SENSOR], 
                                        len, (uint8_t *)json_buffer, false);
        } else {
            ESP_LOGE(GATTS_TABLE_TAG, "JSON string formatting error or buffer too small!");
        }
    }
}

/* 外部调用：触发蜂鸣器报警 (供 main.cpp 时间滞回算法调用) */
void ble_trigger_buzzer(void) {
    if (!is_buzzer_running) {
        xTaskCreate(buzzer_auto_off_task, "buzzer_task", 2048, NULL, 5, NULL);
    }
}

/* 外部调用：强制关闭蜂鸣器 (供 main.cpp 体态恢复正常时调用) */
void ble_stop_buzzer(void) {
    if (is_buzzer_running) {
        is_buzzer_running = false;
        gpio_set_level(BUZZER_PIN, 0);
        ESP_LOGI(GATTS_TABLE_TAG, "Buzzer stopped externally");
    }
}

/* 【新增】数据采集模式：发送原始 13 通道数据 (7路ADC + 6路IMU) */
void ble_send_dataset_json(uint32_t seq, float *adc_data, float *imu_accel, float *imu_gyro) {
    if (!ble_is_connected_and_ready()) return;

    char json_buffer[256];
    int len = snprintf(json_buffer, sizeof(json_buffer),
        "{\"seq\":%lu,\"adc\":[%.1f,%.1f,%.1f,%.1f,%.1f,%.1f,%.1f],"
        "\"imu\":[%.1f,%.1f,%.1f,%.1f,%.1f,%.1f]}",
        seq,
        adc_data[0], adc_data[1], adc_data[2], adc_data[3],
        adc_data[4], adc_data[5], adc_data[6],
        imu_accel[0], imu_accel[1], imu_accel[2],
        imu_gyro[0], imu_gyro[1], imu_gyro[2]);

    if (len > 0 && len < sizeof(json_buffer)) {
        esp_ble_gatts_send_indicate(vest_gatts_if, vest_conn_id,
                                    vest_handle_table[IDX_CHAR_VAL_SENSOR],
                                    len, (uint8_t *)json_buffer, false);
    }
}

/* GAP 与 GATT 事件处理 */
static void gap_event_handler(esp_gap_ble_cb_event_t event, esp_ble_gap_cb_param_t *param) {
    if (event == ESP_GAP_BLE_ADV_DATA_SET_COMPLETE_EVT) {
        esp_ble_gap_start_advertising(&adv_params);
    }
}

static void gatts_profile_event_handler(esp_gatts_cb_event_t event, esp_gatt_if_t gatts_if, esp_ble_gatts_cb_param_t *param) {
    switch (event) {
        case ESP_GATTS_REG_EVT:
            vest_gatts_if = gatts_if;
            esp_ble_gap_set_device_name(SAMPLE_DEVICE_NAME);
            esp_ble_gap_config_adv_data(&adv_data);
            esp_ble_gatts_create_attr_tab(gatt_db, gatts_if, HRS_IDX_NB, SVC_INST_ID);
            break;
        case ESP_GATTS_CREAT_ATTR_TAB_EVT:
            memcpy(vest_handle_table, param->add_attr_tab.handles, sizeof(vest_handle_table));
            esp_ble_gatts_start_service(vest_handle_table[IDX_SVC]);
            break;
        case ESP_GATTS_CONNECT_EVT:
            is_connected = true;
            vest_conn_id = param->connect.conn_id;
            ESP_LOGI(GATTS_TABLE_TAG, "Device connected!");
            break;
        case ESP_GATTS_DISCONNECT_EVT:
            is_connected = false;
            is_notify_enabled = false;
            // 断开连接时，安全起见强行关闭蜂鸣器
            gpio_set_level(BUZZER_PIN, 0); 
            is_buzzer_running = false;
            esp_ble_gap_start_advertising(&adv_params);
            ESP_LOGI(GATTS_TABLE_TAG, "Device disconnected, restarting adv.");
            break;
        case ESP_GATTS_WRITE_EVT:
            if (!param->write.is_prep) {
                // 处理开启通知
                if (vest_handle_table[IDX_CHAR_CFG_SENSOR] == param->write.handle && param->write.len == 2) {
                    uint16_t descr_value = param->write.value[1] << 8 | param->write.value[0];
                    if (descr_value == 0x0001) {
                        is_notify_enabled = true;
                        ESP_LOGI(GATTS_TABLE_TAG, "Notify enabled");
                    } else if (descr_value == 0x0000) {
                        is_notify_enabled = false;
                    }
                }
                
                // 【修改】处理手机下发的控制命令 (触发 3 秒蜂鸣器)
                if (vest_handle_table[IDX_CHAR_VAL_CMD] == param->write.handle) {
                    ESP_LOGI(GATTS_TABLE_TAG, "Received CMD: 0x%02x", param->write.value[0]);
                    
                    if (param->write.value[0] == 0x01) {
                        if (!is_buzzer_running) {
                            // 创建一个后台微型任务执行延时，参数: 函数名, 任务名, 堆栈大小, 传递参数, 优先级, 任务句柄
                            xTaskCreate(buzzer_auto_off_task, "buzzer_task", 2048, NULL, 5, NULL);
                        } else {
                            ESP_LOGW(GATTS_TABLE_TAG, "Buzzer is already running, ignoring CMD 0x01");
                        }
                    } else if (param->write.value[0] == 0x00) {
                        // 【修复】小程序下发0x00强制静音蜂鸣器
                        if (is_buzzer_running) {
                            // 注意：无法直接终止FreeRTOS任务，但可以通过标志位让任务自行退出
                            // 这里直接关闭蜂鸣器GPIO，任务下次检查时会发现已被关闭
                            gpio_set_level(BUZZER_PIN, 0);
                            is_buzzer_running = false;
                            ESP_LOGI(GATTS_TABLE_TAG, "Buzzer force muted by CMD 0x00");
                        }
                    }
                }
                
                if (param->write.need_rsp) {
                    esp_ble_gatts_send_response(gatts_if, param->write.conn_id, param->write.trans_id, ESP_GATT_OK, NULL);
                }
            }
            break;
        default: break;
    }
}

void smart_vest_ble_init(void) {
    /* 初始化蜂鸣器 IO13 管脚 */
    gpio_reset_pin(BUZZER_PIN);
    gpio_set_direction(BUZZER_PIN, GPIO_MODE_OUTPUT);
    gpio_set_level(BUZZER_PIN, 0); // 默认输出低电平，关闭蜂鸣器

    /* 蓝牙底层协议栈初始化 */
    ESP_ERROR_CHECK(esp_bt_controller_mem_release(ESP_BT_MODE_CLASSIC_BT));
    esp_bt_controller_config_t bt_cfg = BT_CONTROLLER_INIT_CONFIG_DEFAULT();
    ESP_ERROR_CHECK(esp_bt_controller_init(&bt_cfg));
    ESP_ERROR_CHECK(esp_bt_controller_enable(ESP_BT_MODE_BLE));
    ESP_ERROR_CHECK(esp_bluedroid_init());
    ESP_ERROR_CHECK(esp_bluedroid_enable());
    ESP_ERROR_CHECK(esp_ble_gatts_register_callback(gatts_profile_event_handler));
    ESP_ERROR_CHECK(esp_ble_gap_register_callback(gap_event_handler));
    ESP_ERROR_CHECK(esp_ble_gatts_app_register(ESP_APP_ID));
    esp_ble_gatt_set_local_mtu(500);
}