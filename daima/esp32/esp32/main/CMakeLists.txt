idf_component_register(SRCS "main.cpp" "adc.c" "ble_server.c" "i2c_config.c" "i2c_mpu6050.c"
                    INCLUDE_DIRS "."
                    REQUIRES nvs_flash bt driver esp_adc)
                    