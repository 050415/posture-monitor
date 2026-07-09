Page({
  data: {
    name: '',
    age: '',
    genderOptions: ['男', '女'],
    genderIndex: 0
  },

  onLoad() {
    const profile = wx.getStorageSync('childProfile')

    if (profile) {
      this.setData({
        name: profile.name || '',
        age: profile.age || '',
        genderIndex: profile.gender === '女' ? 1 : 0
      })
    }
  },

  onNameInput(e) {
    this.setData({
      name: e.detail.value
    })
  },

  onAgeInput(e) {
    this.setData({
      age: e.detail.value
    })
  },

  chooseGender(e) {
    this.setData({
      genderIndex: Number(e.currentTarget.dataset.index)
    })
  },

  saveProfile() {
    if (!this.data.name.trim()) {
      wx.showToast({
        title: '请输入姓名',
        icon: 'none'
      })
      return
    }

    if (!this.data.age.trim()) {
      wx.showToast({
        title: '请输入年龄',
        icon: 'none'
      })
      return
    }

    const profile = {
      name: this.data.name,
      age: this.data.age,
      gender: this.data.genderOptions[this.data.genderIndex]
    }

    wx.setStorageSync('childProfile', profile)

    wx.showToast({
      title: '保存成功',
      icon: 'success'
    })

    setTimeout(() => {
      wx.navigateBack()
    }, 600)
  }
})