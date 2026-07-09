Page({
  data: {
    profile: null
  },

  onShow() {
    const profile = wx.getStorageSync('childProfile') || null
    this.setData({
      profile: profile
    })
  },

  goProfile() {
    wx.navigateTo({
      url: '/pages/profile/profile'
    })
  },

  goMonitor() {
    wx.navigateTo({
      url: '/pages/monitor/monitor'
    })
  },

  goConnect() {
    wx.navigateTo({
      url: '/pages/connect/connect'
    })
  },

  goHistory() {
    wx.navigateTo({
      url: '/pages/history/history'
    })
  }
})