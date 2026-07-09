Page({
  data: {
    deviceList: [],
    searching: false,
    connected: false,
    connectedDeviceName: '',
    connectedDeviceId: '',
    serviceId: '',
    notifyCharId: '',
    writeCharId: '',
    lastReceiveText: ''
  },

  SERVICE_UUID: '000000FF-0000-1000-8000-00805F9B34FB',
  NOTIFY_UUID: '0000FF02-0000-1000-8000-00805F9B34FB',
  WRITE_UUID: '0000FF01-0000-1000-8000-00805F9B34FB',

  onShow() {
    const savedDevice = wx.getStorageSync('connectedDevice')

    if (savedDevice) {
      this.setData({
        connected: true,
        connectedDeviceName: savedDevice.name,
        connectedDeviceId: savedDevice.deviceId,
        serviceId: savedDevice.serviceId || '',
        notifyCharId: savedDevice.notifyCharId || '',
        writeCharId: savedDevice.writeCharId || ''
      })
    }

    // 【修复】监听BLE连接状态变化，设备意外断开时自动感知
    wx.onBLEConnectionStateChange((res) => {
      if (!res.connected && this.data.connected) {
        this.setData({
          connected: false,
          connectedDeviceName: '',
          connectedDeviceId: '',
          serviceId: '',
          notifyCharId: '',
          writeCharId: ''
        })
        wx.removeStorageSync('connectedDevice')
        wx.showToast({
          title: '设备已断开连接',
          icon: 'none'
        })
      }
    })
  },

  openBluetooth() {
    wx.openBluetoothAdapter({
      success: () => {
        wx.showToast({
          title: '蓝牙已打开',
          icon: 'success'
        })
      },
      fail: () => {
        wx.showToast({
          title: '请先打开手机蓝牙',
          icon: 'none'
        })
      }
    })
  },

  startSearch() {
    this.setData({
      deviceList: [],
      searching: true
    })

    wx.startBluetoothDevicesDiscovery({
      allowDuplicatesKey: false,
      success: () => {
        wx.showToast({
          title: '开始搜索',
          icon: 'none'
        })

        wx.onBluetoothDeviceFound((res) => {
          const devices = res.devices || []
          let list = this.data.deviceList

          devices.forEach(device => {
            const name = device.name || device.localName || ''

            if (!name) return

            // 这里只保留 ALIENTEK 设备，避免干扰
            if (name !== 'ALIENTEK') return

            const exists = list.find(item => item.deviceId === device.deviceId)

            if (!exists) {
              list.push({
                name: name,
                deviceId: device.deviceId,
                RSSI: device.RSSI
              })
            }
          })

          this.setData({
            deviceList: list
          })
        })
      },
      fail: () => {
        wx.showToast({
          title: '搜索失败',
          icon: 'none'
        })
      }
    })
  },

  stopSearch() {
    wx.stopBluetoothDevicesDiscovery({
      complete: () => {
        this.setData({
          searching: false
        })
      }
    })
  },

  connectDevice(e) {
    const deviceId = e.currentTarget.dataset.id
    const name = e.currentTarget.dataset.name || '未知设备'

    wx.createBLEConnection({
      deviceId: deviceId,
      success: () => {
        this.setData({
          connected: true,
          connectedDeviceName: name,
          connectedDeviceId: deviceId
        })

        wx.showToast({
          title: '连接成功',
          icon: 'success'
        })

        this.stopSearch()

        // 连接成功后，继续获取服务
        this.getDeviceServices(deviceId)
      },
      fail: () => {
        wx.showToast({
          title: '连接失败',
          icon: 'none'
        })
      }
    })
  },

  getDeviceServices(deviceId) {
    wx.getBLEDeviceServices({
      deviceId,
      success: (res) => {
        const services = res.services || []

        const targetService = services.find(item => {
          return item.uuid.toUpperCase() === this.SERVICE_UUID.toUpperCase()
        })

        if (!targetService) {
          wx.showToast({
            title: '未找到00FF服务',
            icon: 'none'
          })
          return
        }

        this.setData({
          serviceId: targetService.uuid
        })

        this.getDeviceCharacteristics(deviceId, targetService.uuid)
      },
      fail: () => {
        wx.showToast({
          title: '获取服务失败',
          icon: 'none'
        })
      }
    })
  },

  getDeviceCharacteristics(deviceId, serviceId) {
    wx.getBLEDeviceCharacteristics({
      deviceId,
      serviceId,
      success: (res) => {
        const chars = res.characteristics || []

        let notifyChar = null
        let writeChar = null

        chars.forEach(item => {
          const uuid = item.uuid.toUpperCase()

          if (uuid === this.NOTIFY_UUID.toUpperCase()) {
            notifyChar = item
          }

          if (uuid === this.WRITE_UUID.toUpperCase()) {
            writeChar = item
          }
        })

        if (!notifyChar) {
          wx.showToast({
            title: '未找到FF02通知特征值',
            icon: 'none'
          })
          return
        }

        if (!writeChar) {
          wx.showToast({
            title: '未找到FF01写入特征值',
            icon: 'none'
          })
          return
        }

        this.setData({
          notifyCharId: notifyChar.uuid,
          writeCharId: writeChar.uuid
        })

        wx.setStorageSync('connectedDevice', {
          name: this.data.connectedDeviceName,
          deviceId: deviceId,
          serviceId: serviceId,
          notifyCharId: notifyChar.uuid,
          writeCharId: writeChar.uuid
        })

        wx.showToast({
          title: '服务与特征值已找到',
          icon: 'success'
        })
      },
      fail: () => {
        wx.showToast({
          title: '获取特征值失败',
          icon: 'none'
        })
      }
    })
  },

  disconnectDevice() {
    if (!this.data.connectedDeviceId) {
      wx.showToast({
        title: '当前没有连接设备',
        icon: 'none'
      })
      return
    }

    wx.closeBLEConnection({
      deviceId: this.data.connectedDeviceId,
      success: () => {
        this.setData({
          connected: false,
          connectedDeviceName: '',
          connectedDeviceId: '',
          serviceId: '',
          notifyCharId: '',
          writeCharId: ''
        })

        wx.removeStorageSync('connectedDevice')

        wx.showToast({
          title: '已断开连接',
          icon: 'success'
        })
      },
      fail: () => {
        wx.showToast({
          title: '断开失败',
          icon: 'none'
        })
      }
    })
  },
  startNotify() {
    const deviceId = this.data.connectedDeviceId
    const serviceId = this.data.serviceId
    const notifyCharId = this.data.notifyCharId
  
    wx.notifyBLECharacteristicValueChange({
      deviceId,
      serviceId,
      characteristicId: notifyCharId,
      state: true,
      success: () => {
        wx.showToast({
          title: '已开启数据接收',
          icon: 'success'
        })
  
        this.listenData()
      },
      fail: () => {
        wx.showToast({
          title: '开启通知失败',
          icon: 'none'
        })
      }
    })
  },
  listenData() {
    wx.onBLECharacteristicValueChange((res) => {
      const buffer = res.value
      const bytes = new Uint8Array(buffer)
  
      let str = ''
  
      for (let i = 0; i < bytes.length; i++) {
        str += String.fromCharCode(bytes[i])
      }
  
      try {
        let json = JSON.parse(str)
  
        json = this.normalizePostureData(json)
  
        wx.setStorageSync('latestPostureData', json)
  
        this.setData({
          lastReceiveText: JSON.stringify(json)
        })
  

  
      } catch (e) {
        this.setData({
          lastReceiveText: '解析失败：' + str
        })
      }
    })
  },
  
  normalizePostureData(data) {
    if (!data) {
      return null
    }
  
    const postureMap = {
      0: {
        msg: 'head_forward',
        postureText: '头前倾'
      },
      1: {
        msg: 'hunchback',
        postureText: '驼背 / 胸椎后凸'
      },
      2: {
        msg: 'lateral_bias',
        postureText: '左右不对称 / 侧偏趋势'
      },
      3: {
        msg: 'normal',
        postureText: '正常姿态'
      },
      4: {
        msg: 'uneven_shoulders',
        postureText: '高低肩'
      }
    }
  
    const posture = Number(data.posture)
  
    if (!data.msg && postureMap[posture]) {
      data.msg = postureMap[posture].msg
    }
  
    if (!data.postureText && postureMap[posture]) {
      data.postureText = postureMap[posture].postureText
    }
  
    if (data.piezo_v !== undefined && data.piezo_v !== '') {
      data.piezo_v = Number(data.piezo_v).toFixed(3)
    }
  
    return data
  },
  
  mapPostureCode(code) {
    const map = {
      0x01: {
        seq: Date.now(),
        posture: 0,
        msg: 'head_forward',
        postureText: '头前倾',
        piezo_v: ''
      },
      0x02: {
        seq: Date.now(),
        posture: 1,
        msg: 'hunchback',
        postureText: '驼背 / 胸椎后凸',
        piezo_v: ''
      },
      0x03: {
        seq: Date.now(),
        posture: 2,
        msg: 'lateral_bias',
        postureText: '左右不对称 / 侧偏趋势',
        piezo_v: ''
      },
      0x04: {
        seq: Date.now(),
        posture: 3,
        msg: 'normal',
        postureText: '正常姿态',
        piezo_v: ''
      },
      0x05: {
        seq: Date.now(),
        posture: 4,
        msg: 'uneven_shoulders',
        postureText: '高低肩',
        piezo_v: ''
      }
    }
  
    return map[code] || {
      seq: Date.now(),
      posture: code,
      msg: 'unknown',
      postureText: '未知姿态',
      piezo_v: ''
    }
  }
})