Page({
  data: {
    historyList: []
  },

  onShow() {
    const historyList = wx.getStorageSync('historyList') || []
    this.setData({
      historyList: historyList
    })
  },

  clearHistory() {
    wx.showModal({
      title: '提示',
      content: '确定要清空全部历史记录吗？',
      success: (res) => {
        if (res.confirm) {
          wx.setStorageSync('historyList', [])
          this.setData({
            historyList: []
          })

          wx.showToast({
            title: '已清空',
            icon: 'success'
          })
        }
      }
    })
  },
  goWeeklyReport() {
    wx.navigateTo({
      url: '/pages/weeklyReport/weeklyReport'
    })
  }
})