Page({
  data: {
    url: ''
  },

  onLoad(options) {
    const msg = options.msg || 'normal'
    const url = `https://doudou-777.github.io/posture-3d-view/?msg=${msg}`

    this.setData({
      url: url
    })
  }
})