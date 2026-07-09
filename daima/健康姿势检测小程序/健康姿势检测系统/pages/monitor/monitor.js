Page({
  data: {
    profile: null,
    realData: null,

    postureText: '',
    riskLevel: '',
    suggestion: '',

    pointColor: '',
    pointLabel: '',
    riskColor: '',

    autoRunning: false,
    lastSavedAlertType: '',
    alertText: '',
    isAbnormal: false,

    aiLoading: false,
    lastAiAdviceType: ''
  },

  timer: null,
  aiTimer: null,

  onShow() {
    const profile = wx.getStorageSync('childProfile') || null
    const realData = wx.getStorageSync('latestPostureData') || null

    this.setData({
      profile: profile
    })

    this.updateRealData(realData)
    this.startAutoRefresh()
  },

  onHide() {
    this.stopAutoRefresh()
  },

  onUnload() {
    this.stopAutoRefresh()

    if (this.aiTimer) {
      clearTimeout(this.aiTimer)
      this.aiTimer = null
    }
  },

  startAutoRefresh() {
    if (this.timer) return

    this.setData({
      autoRunning: true
    })

    this.timer = setInterval(() => {
      const realData = wx.getStorageSync('latestPostureData') || null
      this.updateRealData(realData)
    }, 1000)
  },

  stopAutoRefresh() {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }

    this.setData({
      autoRunning: false
    })
  },

  updateRealData(realData) {
    let postureText = ''
    let riskLevel = ''
    let suggestion = ''
    let pointColor = ''
    let pointLabel = ''
    let riskColor = ''
    let alertText = ''
    let isAbnormal = false

    if (realData && realData.msg) {
      if (realData.msg === 'normal') {
        postureText = '正常姿态'
        riskLevel = '低风险'
        suggestion = '当前人体姿态整体正常，请继续保持。建议保持自然直立状态，避免长时间维持同一姿势，每隔一段时间活动肩颈和背部。'
        pointColor = '#72B09F'
        pointLabel = '正常'
        riskColor = '#72B09F'
        alertText = '当前姿态正常'
        isAbnormal = false

      } else if (realData.msg === 'head_forward') {
        postureText = '头前倾'
        riskLevel = '中风险'
        suggestion = this.getLocalAdvice('head_forward')
        pointColor = '#D99025'
        pointLabel = '颈部'
        riskColor = '#D99025'
        alertText = '检测到头前倾，请注意颈部姿态'
        isAbnormal = true

      } else if (realData.msg === 'hunchback') {
        postureText = '驼背 / 胸椎后凸'
        riskLevel = '高风险'
        suggestion = this.getLocalAdvice('hunchback')
        pointColor = '#E5533D'
        pointLabel = '胸背部'
        riskColor = '#E5533D'
        alertText = '检测到驼背或胸椎后凸，请及时调整姿态'
        isAbnormal = true

      } else if (realData.msg === 'uneven_shoulders') {
        postureText = '高低肩'
        riskLevel = '中风险'
        suggestion = this.getLocalAdvice('uneven_shoulders')
        pointColor = '#E5533D'
        pointLabel = '肩部'
        riskColor = '#E5533D'
        alertText = '检测到高低肩，请调整肩部受力平衡'
        isAbnormal = true

      } else if (realData.msg === 'lateral_bias') {
        postureText = '左右不对称 / 侧偏趋势'
        riskLevel = '高风险'
        suggestion = this.getLocalAdvice('lateral_bias')
        pointColor = '#E5533D'
        pointLabel = '脊柱'
        riskColor = '#E5533D'
        alertText = '检测到左右姿态不对称，请及时调整'
        isAbnormal = true

      } else {
        postureText = realData.postureText || realData.msg
        riskLevel = '待判断'
        suggestion = '当前状态未建立对应建议，请继续观察。'
        pointColor = '#29413E'
        pointLabel = '异常'
        riskColor = '#29413E'
        alertText = '检测到未知姿态状态'
        isAbnormal = true
      }

    } else {
      alertText = '等待姿态数据接入'
      suggestion = '请先连接设备并开启数据接收。'
    }

    this.setData({
      realData: realData,
      postureText: postureText,
      riskLevel: riskLevel,
      suggestion: suggestion,
      pointColor: pointColor,
      pointLabel: pointLabel,
      riskColor: riskColor,
      alertText: alertText,
      isAbnormal: isAbnormal
    })

    this.getAiAdvice(realData, postureText, riskLevel)
    this.autoSaveIfAbnormal(realData, postureText, riskLevel, suggestion)
  },

  getAiAdvice(realData, postureText, riskLevel) {
    if (!realData || !realData.msg) return

    const abnormalList = [
      'head_forward',
      'hunchback',
      'uneven_shoulders',
      'lateral_bias'
    ]

    if (!abnormalList.includes(realData.msg)) {
      this.setData({
        lastAiAdviceType: '',
        aiLoading: false
      })
      return
    }

    // 同一种异常连续出现时，不反复调用 DeepSeek，避免一直请求
    if (this.data.lastAiAdviceType === realData.msg) {
      return
    }

    const fallbackAdvice = this.getLocalAdvice(realData.msg)

    // 先显示本地建议，不让页面一直停在“AI正在生成”
    this.setData({
      suggestion: fallbackAdvice,
      aiLoading: true,
      lastAiAdviceType: realData.msg
    })

    let finished = false

    if (this.aiTimer) {
      clearTimeout(this.aiTimer)
      this.aiTimer = null
    }

    // 最多等 6 秒，超时就保留本地建议
    this.aiTimer = setTimeout(() => {
      if (!finished) {
        finished = true

        this.setData({
          suggestion: fallbackAdvice,
          aiLoading: false
        })

        this.updateLatestHistoryAdvice(realData.msg, fallbackAdvice)
      }
    }, 6000)

    wx.cloud.callFunction({
      name: 'getAiAdvice',
      data: {
        postureText: postureText,
        riskLevel: riskLevel,
        msg: realData.msg,
        piezo_v: realData.piezo_v
      },
      success: (res) => {
        if (finished) return

        finished = true

        if (this.aiTimer) {
          clearTimeout(this.aiTimer)
          this.aiTimer = null
        }

        const result = res.result || {}
        const advice = result.advice || fallbackAdvice

        this.setData({
          suggestion: advice,
          aiLoading: false
        })

        this.updateLatestHistoryAdvice(realData.msg, advice)
      },
      fail: () => {
        if (finished) return

        finished = true

        if (this.aiTimer) {
          clearTimeout(this.aiTimer)
          this.aiTimer = null
        }

        this.setData({
          suggestion: fallbackAdvice,
          aiLoading: false
        })

        this.updateLatestHistoryAdvice(realData.msg, fallbackAdvice)
      }
    })
  },

  getLocalAdvice(msg) {
    if (msg === 'head_forward') {
      return '当前检测到头前倾趋势，建议先将头部轻轻向后收，使耳朵尽量位于肩部正上方，避免长时间低头看手机或电脑。使用屏幕时可适当抬高设备高度，让视线保持平视。每隔30分钟活动颈部，可做轻柔的收下巴、颈后伸展和肩颈放松动作，减少颈部持续前伸带来的压力。'
    }

    if (msg === 'hunchback') {
      return '当前检测到驼背或胸椎后凸趋势，建议及时调整坐姿，使背部自然挺直并靠近椅背，双肩向后放松，避免含胸伏案。可以适当打开胸廓，进行胸前肌肉拉伸和上背部伸展练习。日常学习或工作时应避免长时间弯背，每隔一段时间起身活动，帮助背部恢复自然姿态。'
    }

    if (msg === 'uneven_shoulders') {
      return '当前检测到高低肩趋势，建议先检查双肩是否处于同一高度，避免单侧耸肩、单肩背包或身体长期偏向一侧。坐立时应让双肩自然放松，左右手臂受力尽量均衡。平时可进行肩颈放松、双侧肩部拉伸和上肢对称活动，帮助改善肩部受力不平衡。'
    }

    if (msg === 'lateral_bias') {
      return '当前检测到左右不对称或侧偏趋势，建议调整身体重心，使躯干保持居中，双脚平放地面，左右臀部均匀受力，避免长期翘腿、歪坐或单侧倚靠。日常可进行躯干两侧对称拉伸和核心稳定练习，减少身体长期偏向一侧造成的不平衡。'
    }

    return '当前姿态存在异常趋势，建议先调整坐姿或站姿，使头部、肩部和躯干保持自然对齐，避免长时间低头、含胸、弯背或身体偏向一侧。每隔30分钟起身活动，适当进行肩颈放松和背部伸展。'
  },

  autoSaveIfAbnormal(realData, postureText, riskLevel, suggestion) {
    if (!this.data.profile) return
    if (!realData || !realData.msg) return

    const abnormalList = [
      'head_forward',
      'hunchback',
      'uneven_shoulders',
      'lateral_bias'
    ]

    if (!abnormalList.includes(realData.msg)) return

    if (this.data.lastSavedAlertType === realData.msg) return

    const historyList = wx.getStorageSync('historyList') || []

    const record = {
      id: Date.now(),

      name: this.data.profile.name,
      age: this.data.profile.age,
      gender: this.data.profile.gender,

      postureText: postureText,
      riskLevel: riskLevel,
      suggestion: suggestion,

      seq: realData.seq,
      posture: realData.posture,
      msg: realData.msg,
      piezo_v: realData.piezo_v,

      time: this.formatTime(new Date())
    }

    historyList.unshift(record)

    // 【修复】限制历史记录最多500条，防止localStorage溢出
    if (historyList.length > 500) {
      historyList.length = 500
    }

    wx.setStorageSync('historyList', historyList)

    this.setData({
      lastSavedAlertType: realData.msg
    })
  },

  updateLatestHistoryAdvice(msg, advice) {
    const historyList = wx.getStorageSync('historyList') || []

    if (historyList.length === 0) return
    if (historyList[0].msg !== msg) return

    historyList[0].suggestion = advice
    wx.setStorageSync('historyList', historyList)
  },

  sendDeviceCommand(commandByte) {
    const deviceInfo = wx.getStorageSync('connectedDevice')

    if (!deviceInfo || !deviceInfo.deviceId || !deviceInfo.serviceId || !deviceInfo.writeCharId) {
      return
    }

    const buffer = new ArrayBuffer(1)
    const dataView = new DataView(buffer)
    dataView.setUint8(0, commandByte)

    wx.writeBLECharacteristicValue({
      deviceId: deviceInfo.deviceId,
      serviceId: deviceInfo.serviceId,
      characteristicId: deviceInfo.writeCharId,
      value: buffer
    })
  },

  go3DModel() {
    const msg = this.data.realData && this.data.realData.msg
      ? this.data.realData.msg
      : 'normal'

    wx.navigateTo({
      url: `/pages/model3d/model3d?msg=${msg}`
    })
  },

  formatTime(date) {
    const y = date.getFullYear()
    const m = String(date.getMonth() + 1).padStart(2, '0')
    const d = String(date.getDate()).padStart(2, '0')
    const h = String(date.getHours()).padStart(2, '0')
    const min = String(date.getMinutes() + '').padStart(2, '0')
    const s = String(date.getSeconds() + '').padStart(2, '0')

    return `${y}-${m}-${d} ${h}:${min}:${s}`
  }
})