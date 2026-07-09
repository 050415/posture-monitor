Page({
  data: {
    report: {
      total: 0,
      mainType: '暂无',
      avgVoltage: '--',
      maxVoltage: '--',
      minVoltage: '--',
      startDate: '',
      endDate: '',
      summary: '',
      advice: '',

      improvementStatus: '暂无数据',
      improvementText: '',
      earlyCount: 0,
      lateCount: 0,
      earlyAvgVoltage: '--',
      lateAvgVoltage: '--'
    },

    typeList: [
      {
        key: 'head_forward',
        name: '头前倾',
        count: 0,
        percentText: '0%'
      },
      {
        key: 'hunchback',
        name: '驼背 / 胸椎后凸',
        count: 0,
        percentText: '0%'
      },
      {
        key: 'uneven_shoulders',
        name: '高低肩',
        count: 0,
        percentText: '0%'
      },
      {
        key: 'lateral_bias',
        name: '左右不对称 / 侧偏趋势',
        count: 0,
        percentText: '0%'
      }
    ],

    weekRecords: [],
    reportText: ''
  },

  onShow() {
    this.generateWeeklyReport()
  },

  generateWeeklyReport() {
    const historyList = wx.getStorageSync('historyList') || []

    const now = new Date()
    const endDate = this.formatDate(now)

    const start = new Date()
    start.setDate(now.getDate() - 6)
    start.setHours(0, 0, 0, 0)

    const startDate = this.formatDate(start)

    const weekRecords = historyList.filter(item => {
      if (!item.time) return false

      const itemDate = new Date(item.time.replace(/-/g, '/'))

      return itemDate >= start && itemDate <= now
    })

    const typeMap = {
      head_forward: {
        name: '头前倾',
        count: 0
      },
      hunchback: {
        name: '驼背 / 胸椎后凸',
        count: 0
      },
      uneven_shoulders: {
        name: '高低肩',
        count: 0
      },
      lateral_bias: {
        name: '左右不对称 / 侧偏趋势',
        count: 0
      }
    }

    const voltages = []

    weekRecords.forEach(item => {
      if (item.msg && typeMap[item.msg]) {
        typeMap[item.msg].count += 1
      }

      if (item.piezo_v !== undefined && item.piezo_v !== '') {
        const v = Number(item.piezo_v)

        if (!isNaN(v)) {
          voltages.push(v)
        }
      }
    })

    const total = weekRecords.length

    const typeList = [
      {
        key: 'head_forward',
        name: typeMap.head_forward.name,
        count: typeMap.head_forward.count
      },
      {
        key: 'hunchback',
        name: typeMap.hunchback.name,
        count: typeMap.hunchback.count
      },
      {
        key: 'uneven_shoulders',
        name: typeMap.uneven_shoulders.name,
        count: typeMap.uneven_shoulders.count
      },
      {
        key: 'lateral_bias',
        name: typeMap.lateral_bias.name,
        count: typeMap.lateral_bias.count
      }
    ].map(item => {
      const percent = total === 0 ? 0 : Math.round(item.count * 100 / total)

      return {
        ...item,
        percentText: percent + '%'
      }
    })

    let mainType = '暂无'

    if (weekRecords.length > 0) {
      const sorted = typeList.slice().sort((a, b) => b.count - a.count)

      if (sorted[0].count > 0) {
        mainType = sorted[0].name
      }
    }

    let avgVoltage = '--'
    let maxVoltage = '--'
    let minVoltage = '--'

    if (voltages.length > 0) {
      const sum = voltages.reduce((a, b) => a + b, 0)
      avgVoltage = (sum / voltages.length).toFixed(3)
      maxVoltage = Math.max(...voltages).toFixed(3)
      minVoltage = Math.min(...voltages).toFixed(3)
    }

    const summary = this.buildSummary(weekRecords.length, mainType, typeList)
    const advice = this.buildAdvice(mainType, typeList)
    const improvement = this.buildImprovementAnalysis(weekRecords, start, now)

    const report = {
      total: weekRecords.length,
      mainType,
      avgVoltage,
      maxVoltage,
      minVoltage,
      startDate,
      endDate,
      summary,
      advice,

      improvementStatus: improvement.improvementStatus,
      improvementText: improvement.improvementText,
      earlyCount: improvement.earlyCount,
      lateCount: improvement.lateCount,
      earlyAvgVoltage: improvement.earlyAvgVoltage,
      lateAvgVoltage: improvement.lateAvgVoltage
    }

    const reportText = this.buildReportText(report, typeList, weekRecords)

    this.setData({
      report,
      typeList,
      weekRecords,
      reportText
    })
  },

  buildSummary(total, mainType, typeList) {
    if (total === 0) {
      return '本周暂无异常姿态记录，说明当前系统未检测到明显异常事件。建议继续保持良好坐姿和站姿，并定期进行姿态监测。'
    }

    const detail = typeList
      .filter(item => item.count > 0)
      .map(item => `${item.name}${item.count}次`)
      .join('，')

    return `本周共记录异常姿态${total}次，其中${detail}。本周出现频率最高的异常姿态为“${mainType}”，说明该类姿态问题在本周相对更明显，需要在日常学习、工作或使用电子设备时重点关注。`
  },

  buildAdvice(mainType, typeList) {
    const total = typeList.reduce((sum, item) => sum + item.count, 0)

    if (total === 0) {
      return '建议继续保持头部、肩部和躯干自然对齐，避免长时间低头、含胸、弯背或身体偏向一侧。可每隔30分钟进行一次肩颈放松和背部伸展，帮助维持良好姿态。'
    }

    if (mainType === '头前倾') {
      return '本周主要异常集中在头前倾。建议减少长时间低头看手机或电脑，适当抬高屏幕高度，使视线尽量保持平视。坐姿中可轻轻收下巴，让耳朵尽量位于肩部正上方。每隔一段时间进行颈部后缩训练、肩颈放松和轻柔拉伸，减少颈部持续前伸。'
    }

    if (mainType === '驼背 / 胸椎后凸') {
      return '本周主要异常集中在驼背或胸椎后凸。建议学习或工作时让背部自然挺直并靠近椅背，双肩向后放松，避免长时间含胸伏案。可以适当进行胸前肌肉拉伸、上背部伸展和肩胛收缩练习，每隔30分钟起身活动，减少背部长期前屈。'
    }

    if (mainType === '高低肩') {
      return '本周主要异常集中在高低肩。建议检查是否存在单肩背包、单侧支撑身体或长期歪坐等习惯。坐立时应让双肩自然放松，左右肩尽量保持同一高度，双侧手臂受力均衡。平时可进行肩颈放松和双侧肩部对称拉伸，减少单侧肌肉长期紧张。'
    }

    if (mainType === '左右不对称 / 侧偏趋势') {
      return '本周主要异常集中在左右不对称或侧偏趋势。建议坐姿保持身体居中，双脚平放地面，左右臀部均匀受力，避免长期翘腿、歪坐或单侧倚靠。日常可进行躯干两侧对称拉伸和核心稳定练习，减少身体长期向一侧偏移。'
    }

    return '本周存在多种姿态异常，建议从整体坐姿和站姿入手，使头部、肩部和躯干保持自然对齐。避免长时间保持固定姿势，每隔30分钟起身活动，进行肩颈放松、胸背部伸展和左右侧均衡拉伸。'
  },

  buildImprovementAnalysis(weekRecords, startDateObj, nowDateObj) {
    if (!weekRecords || weekRecords.length < 2) {
      return {
        improvementStatus: '数据不足',
        improvementText: '本周异常记录数量较少，暂时无法准确判断调整后是否改善。建议继续保持监测，积累更多连续数据后再进行趋势判断。',
        earlyCount: 0,
        lateCount: weekRecords ? weekRecords.length : 0,
        earlyAvgVoltage: '--',
        lateAvgVoltage: '--'
      }
    }

    const mid = new Date(startDateObj)
    mid.setDate(startDateObj.getDate() + 3)
    mid.setHours(23, 59, 59, 999)

    const earlyRecords = []
    const lateRecords = []

    weekRecords.forEach(item => {
      if (!item.time) return

      const itemDate = new Date(item.time.replace(/-/g, '/'))

      if (itemDate <= mid) {
        earlyRecords.push(item)
      } else {
        lateRecords.push(item)
      }
    })

    const earlyCount = earlyRecords.length
    const lateCount = lateRecords.length

    const earlyAvgVoltage = this.calcAvgVoltage(earlyRecords)
    const lateAvgVoltage = this.calcAvgVoltage(lateRecords)

    let improvementStatus = ''
    let improvementText = ''

    if (earlyCount === 0 && lateCount === 0) {
      improvementStatus = '暂无异常'
      improvementText = '本周未记录到异常姿态，说明当前监测周期内姿态状态较稳定。建议继续保持良好坐姿和站姿，并定期进行姿态监测。'
    } else if (earlyCount === 0 && lateCount > 0) {
      improvementStatus = '仍需关注'
      improvementText = `本周前半段未记录异常，后半段记录到${lateCount}次异常姿态，说明近期姿态状态出现一定波动。建议重点关注最近几天的学习、工作或使用电子设备时长，及时调整坐姿和站姿，减少异常姿态持续时间。`
    } else if (earlyCount > 0 && lateCount === 0) {
      improvementStatus = '改善明显'
      improvementText = `本周前半段记录到${earlyCount}次异常姿态，后半段未记录到异常，说明经过调整后姿态状态有明显改善。建议继续保持当前调整方式，如定时活动肩颈、保持屏幕高度合适、减少含胸低头等。`
    } else if (lateCount < earlyCount) {
      improvementStatus = '有所改善'
      improvementText = `本周前半段记录到${earlyCount}次异常姿态，后半段减少为${lateCount}次，说明经过姿态调整后异常出现频率有所下降。建议继续保持调整习惯，并重点关注本周主要异常姿态，进一步减少长时间低头、含胸、歪坐或单侧受力。`
    } else if (lateCount === earlyCount) {
      improvementStatus = '基本稳定'
      improvementText = `本周前半段和后半段异常次数均为${earlyCount}次，说明姿态状态整体变化不大。建议继续观察，并加强主动调整，例如每隔30分钟起身活动、保持肩颈放松、让躯干居中，避免异常姿态长期持续。`
    } else {
      improvementStatus = '仍需加强'
      improvementText = `本周前半段记录到${earlyCount}次异常姿态，后半段增加为${lateCount}次，说明近期异常姿态出现频率有所上升。建议及时检查学习或工作姿势，减少长时间固定姿态，并重点针对高频异常进行调整。`
    }

    return {
      improvementStatus,
      improvementText,
      earlyCount,
      lateCount,
      earlyAvgVoltage,
      lateAvgVoltage
    }
  },

  calcAvgVoltage(records) {
    const voltages = []

    records.forEach(item => {
      if (item.piezo_v !== undefined && item.piezo_v !== '') {
        const v = Number(item.piezo_v)

        if (!isNaN(v)) {
          voltages.push(v)
        }
      }
    })

    if (voltages.length === 0) {
      return '--'
    }

    const sum = voltages.reduce((a, b) => a + b, 0)
    return (sum / voltages.length).toFixed(3)
  },

  buildReportText(report, typeList, weekRecords) {
    const distributionText = typeList
      .map(item => `${item.name}：${item.count}次`)
      .join('\n')

    return `人体姿态监测周报告

统计周期：${report.startDate} 至 ${report.endDate}

一、本周检测概况
本周共记录异常姿态 ${report.total} 次。
本周主要异常姿态：${report.mainType}

二、异常类型分布
${distributionText}

三、传感数据概况
平均压电电压：${report.avgVoltage} V
最高压电电压：${report.maxVoltage} V
最低压电电压：${report.minVoltage} V

四、综合分析
${report.summary}

五、调整后改善情况
改善判断：${report.improvementStatus}
前半周异常次数：${report.earlyCount}次
后半周异常次数：${report.lateCount}次
前半周平均压电电压：${report.earlyAvgVoltage} V
后半周平均压电电压：${report.lateAvgVoltage} V
${report.improvementText}

六、改善建议
${report.advice}

七、记录说明
本报告基于小程序本地保存的异常姿态记录自动生成，仅用于姿态监测和日常健康管理参考。`
  },

  copyReport() {
    wx.setClipboardData({
      data: this.data.reportText,
      success: () => {
        wx.showToast({
          title: '报告已复制',
          icon: 'success'
        })
      }
    })
  },

  formatDate(date) {
    const y = date.getFullYear()
    const m = String(date.getMonth() + 1).padStart(2, '0')
    const d = String(date.getDate()).padStart(2, '0')

    return `${y}-${m}-${d}`
  }
})