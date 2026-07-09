"""
BLE 数据采集工具
用途：通过蓝牙连接 ESP32 智能背心，采集原始传感器数据并保存为 CSV 文件。
依赖：pip install bleak
使用：
  1. 修改下方 CURRENT_LABEL 为当前要采集的体态标签
  2. 穿戴好背心并保持对应体态
  3. 运行 python data_collector.py
  4. 采集完毕后按 Ctrl+C 停止
"""

import asyncio
import json
import csv
import time
from bleak import BleakClient, BleakScanner

# ================= 配置区 =================
DEVICE_NAME = "ALIENTEK"
CHARACTERISTIC_UUID = "0000FF02-0000-1000-8000-00805f9b34fb"

# 可选值: "normal", "head_forward", "hunchback", "uneven_shoulders", "lateral_bias"
CURRENT_LABEL = "normal"

CSV_FILENAME = "vest_dataset.csv"
# ==========================================

CSV_HEADER = [
    "timestamp", "seq",
    "adc_1", "adc_2", "adc_3", "adc_4", "adc_5", "adc_6", "adc_7",
    "acc_x", "acc_y", "acc_z",
    "gyro_x", "gyro_y", "gyro_z",
    "label"
]

json_buffer = ""

def init_csv():
    """初始化 CSV 文件，写入表头（仅在文件不存在时）"""
    try:
        with open(CSV_FILENAME, 'x', newline='', encoding='utf-8') as f:
            writer = csv.writer(f)
            writer.writerow(CSV_HEADER)
        print(f"已创建数据文件: {CSV_FILENAME}")
    except FileExistsError:
        # 文件已存在，追加模式
        print(f"数据文件已存在，将追加数据到: {CSV_FILENAME}")

def notification_handler(sender, data):
    """
    BLE 数据通知回调。
    兼容两种 JSON 格式：
    1. 数据采集格式: {"seq":N, "adc":[...], "imu":[...]}
    2. 推理结果格式: {"seq":N, "posture":N, "msg":"...", "piezo_v":N}
    """
    global json_buffer
    try:
        json_buffer += data.decode('utf-8')

        while '{' in json_buffer and '}' in json_buffer:
            start_idx = json_buffer.index('{')
            end_idx = json_buffer.index('}') + 1

            complete_json_str = json_buffer[start_idx:end_idx]
            json_buffer = json_buffer[end_idx:]

            payload = json.loads(complete_json_str)

            seq = payload.get("seq", 0)

            # 格式1: 原始数据采集格式 {"adc": [...], "imu": [...]}
            if "adc" in payload and "imu" in payload:
                adc = payload["adc"]
                imu = payload["imu"]
                current_time = time.time()
                row = [current_time, seq] + adc + imu + [CURRENT_LABEL]

                with open(CSV_FILENAME, 'a', newline='', encoding='utf-8') as f:
                    writer = csv.writer(f)
                    writer.writerow(row)

                print(f"[{CURRENT_LABEL}] 录入成功: Seq={seq}, ADC1={adc[0]:.1f}")

            # 格式2: 推理结果格式 {"posture":N, "msg": "...", "piezo_v":N}
            elif "posture" in payload and "msg" in payload:
                print(f"[警告] 收到推理结果格式 (非原始数据)，已跳过。"
                      f"请确保 ESP32 固件处于数据采集模式。"
                      f" Posture={payload['posture']}, Msg={payload['msg']}")
            else:
                print(f"[警告] 未知 JSON 格式: {complete_json_str[:80]}")

    except json.JSONDecodeError:
        # 可能是不完整的 JSON，等待更多数据
        pass
    except Exception as e:
        print(f"解析错误: {e}")
        json_buffer = ""

async def main():
    init_csv()
    print(f"正在搜索蓝牙设备: {DEVICE_NAME} ...")

    devices = await BleakScanner.discover(timeout=5.0)
    target_device = next((d for d in devices if d.name == DEVICE_NAME), None)

    if not target_device:
        print(f"未找到设备 '{DEVICE_NAME}'，请确认已开机。")
        return

    print(f"找到设备，正在连接...")

    async with BleakClient(target_device.address) as client:
        print("连接成功！等待底层 MTU 协商 (1.5秒)...")
        await asyncio.sleep(1.5)

        print(f"当前录入标签为: >>> {CURRENT_LABEL} <<<")
        print("按下 Ctrl+C 停止录制。")

        await client.start_notify(CHARACTERISTIC_UUID, notification_handler)

        try:
            while True:
                await asyncio.sleep(1.0)
        except KeyboardInterrupt:
            print("\n停止录制，数据已安全保存。")
        finally:
            await client.stop_notify(CHARACTERISTIC_UUID)

if __name__ == "__main__":
    asyncio.run(main())
