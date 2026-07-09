#ifndef __I2C_MPU6050_H__
#define __I2C_MPU6050_H__

#include "i2c_config.h"
#include "esp_log.h"

/* 适配新版 ESP-IDF 的 Tick 转换宏 */
#define MPU6050_TICKS_TO_WAIT           (100 / portTICK_PERIOD_MS)  

#define MPU6050_SLAVE_ADDRESS           0x68    

#define MPU6050_REG_WHO_AM_I            0x75
#define MPU6050_REG_SELF_TEST_X_GYRO    0x00
#define MPU6050_REG_SMPLRT_DIV          0x19
#define MPU6050_REG_CONFIG              0x1A
#define MPU6050_REG_GYRO_CONFIG         0x1B
#define MPU6050_REG_ACCEL_CONFIG        0x1C
#define MPU6050_REG_ACCEL_CONFIG_2      0x1D
#define MPU6050_REG_PWR_MGMT_1          0x6B
#define MPU6050_REG_ACCEL_XOUT_H        0x3B
#define MPU6050_REG_ACCEL_XOUT_L        0x3C

#define MPU6050_DLPF_BW_256             0x00
#define MPU6050_DLPF_BW_188             0x01
#define MPU6050_DLPF_BW_98              0x02
#define MPU6050_DLPF_BW_42              0x03
#define MPU6050_DLPF_BW_20              0x04
#define MPU6050_DLPF_BW_10              0x05
#define MPU6050_DLPF_BW_5               0x06

#define MPU6050_VAL_WHO_AM_I            0x68    
#define MPU9250_VAL_WHO_AM_I            0x71    
#define ICM20600_VAL_WHO_AM_I           0x11    
#define ICM20602_VAL_WHO_AM_I           0x12    
#define ICM20608_VAL_WHO_AM_I           0xAE    

void i2c_mpu6050_init(i2c_port_t i2c_num);
void i2c_mpu6050_get_accel_gyro(i2c_port_t i2c_num, int16_t *accel, int16_t *gyro);

#endif