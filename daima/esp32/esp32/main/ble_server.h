#ifndef __BLE_SERVER_H
#define __BLE_SERVER_H

#include <stdint.h>
#include <stdbool.h>

// 引入 C++ 兼容保护，确保在 main.cpp (C++) 中调用时不会出现符号链接错误
#ifdef __cplusplus
extern "C" {
#endif

/* 属性表索引状态机 (保持不变) */
enum
{
    IDX_SVC,
    IDX_CHAR_CMD,           /* 接收手机下发命令 */
    IDX_CHAR_VAL_CMD,

    IDX_CHAR_SENSOR,        /* UUID: 0xFF02, 向手机发送传感器 JSON 数据 */
    IDX_CHAR_VAL_SENSOR,
    IDX_CHAR_CFG_SENSOR,    /* 客户端特征配置描述符(用于开启Notify) */

    HRS_IDX_NB,
};

/**
 * @brief 初始化蓝牙服务
 */
void smart_vest_ble_init(void);

/**
 * @brief 检查手机APP是否已经连接并开启了通知
 * @return true 已经连接且开启Notify, false 未就绪
 */
bool ble_is_connected_and_ready(void);

/**
 * @brief 【全新升级】打包并发送 1D-CNN 推理结果至手机 APP (UUID: 0xFF02)
 * * 发送格式（UTF-8 纯文本 JSON）: 
 * {"seq":1,"posture":2,"msg":"hunchback","piezo_v":2.43}
 * * @param seq         当前发送的上行数据序列号 (自增)
 * @param posture_id  模型分类预测出的姿态类别 ID (0~4)
 * @param msg         姿态名称英文字符串标签 (如 "hunchback")
 * @param piezo_v     代表性的压电传感器电压值 (float)
 */
void ble_send_posture_json(uint32_t seq, int posture_id, const char* msg, float piezo_v);

/**
 * @brief 保留项：发送用于模型训练的原始数据集 (包含 7路ADC + 6路IMU)
 * 若以后需要重新扩大数据集录制，可以继续调用此函数
 */
void ble_send_dataset_json(uint32_t seq, float *adc_data, float *imu_accel, float *imu_gyro);

/**
 * @brief 外部调用：触发蜂鸣器报警 (3秒后自动关闭)
 * @note  供 main.cpp 中时间滞回算法检测到持续异常时调用
 */
void ble_trigger_buzzer(void);

/**
 * @brief 外部调用：强制关闭蜂鸣器
 * @note  供 main.cpp 中体态恢复正常时立即解除报警
 */
void ble_stop_buzzer(void);

#ifdef __cplusplus
}
#endif

#endif /* __BLE_SERVER_H */