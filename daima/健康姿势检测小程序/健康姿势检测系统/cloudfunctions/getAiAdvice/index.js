const cloud = require('wx-server-sdk')

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
})

let fetchFn
try {
  fetchFn = fetch
} catch (e) {
  fetchFn = require('node-fetch')
}

exports.main = async (event) => {
  const {
    postureText = '',
    riskLevel = '',
    msg = '',
    piezo_v = ''
  } = event

  const apiKey = process.env.DEEPSEEK_API_KEY

  const fallbackAdvice = '当前检测到姿态存在异常，建议先调整坐姿或站姿，使头部自然位于肩部正上方，避免长时间低头、含胸、弯背或身体偏向一侧。可以尝试收下巴、放松肩颈、打开胸廓，并让背部保持自然挺直。日常使用手机或电脑时，应适当抬高屏幕高度，每隔30分钟起身活动，进行肩颈放松、背部伸展和左右侧均衡拉伸，减少异常姿态持续时间。'

  if (!apiKey) {
    return {
      success: false,
      advice: fallbackAdvice
    }
  }

  // 【优化】每种体态的详细针对性指导，引导模型输出更丰富的内容
  const postureGuideMap = {
    head_forward: {
      problem: '头前倾（颈椎前伸）',
      mechanism: '长期低头或屏幕位置过低，导致颈椎下段与胸椎上段过度屈曲，斜方肌上束被迫长时间拉伸以支撑头部重量，颈部后侧肌群持续紧张疲劳。',
      keyPoints: [
        '头部应位于肩部正上方，耳朵与肩膀对齐',
        '屏幕顶部与视线平齐或略低',
        '收下巴训练：轻轻向后收下巴，保持5秒，重复10次',
        '颈部后缩练习：仰头看天花板，保持3秒',
        '每30分钟做一次颈部环绕和肩颈拉伸'
      ],
      dailyTips: [
        '使用手机时尽量抬高手臂，避免长时间低头',
        '看书或用电脑时调整座椅高度，使视线自然平视',
        '睡觉时枕头高度应保持颈椎自然弧度，不宜过高或过低',
        '避免长时间单侧歪头夹电话'
      ]
    },
    hunchback: {
      problem: '驼背（胸椎后凸）',
      mechanism: '长期含胸伏案导致胸椎曲度增大，肩胛骨外展，菱形肌和中下斜方肌被过度拉长而无力，胸前肌群（胸小肌等）持续缩短紧张。',
      keyPoints: [
        '背部自然挺直并靠近椅背，双肩向后放松',
        '打开胸廓：双手在背后交叉，挺胸保持10秒',
        '胸肌拉伸：手臂撑墙，身体前倾拉伸胸部',
        '肩胛骨内收练习：双肩向后夹紧肩胛骨，保持5秒',
        '上背部伸展：双手抱头，肘部向后打开'
      ],
      dailyTips: [
        '避免长时间弯背伏案，每隔30分钟起身活动',
        '使用电脑时屏幕应与眼睛保持适当距离',
        '背包不宜过重，双肩背包优于单肩包',
        '睡觉时选择支撑性好的床垫，避免过软'
      ]
    },
    uneven_shoulders: {
      problem: '高低肩',
      mechanism: '长期单侧耸肩、单肩背包或身体偏向一侧，导致两侧斜方肌、肩胛提肌受力不均衡，一侧持续紧张缩短，另一侧被动拉长。',
      keyPoints: [
        '检查双肩是否处于同一高度',
        '双肩自然放松，左右手臂受力均衡',
        '单侧拉伸：低侧肩膀向上提拉，高侧向下放松',
        '双侧对称练习：耸肩→放松，双侧同时进行',
        '肩胛骨对称性训练：双侧同时做肩胛骨内收'
      ],
      dailyTips: [
        '避免长期单肩背包，改用双肩背包或手提包',
        '坐立时不要习惯性偏向一侧',
        '使用电脑时双臂应自然放在桌面上，双肩等高',
        '定期检查并调整坐姿，保持身体居中'
      ]
    },
    lateral_bias: {
      problem: '脊柱侧偏（左右不对称）',
      mechanism: '长期翘腿、歪坐或单侧倚靠，导致腰椎或下胸椎侧弯，单侧竖脊肌代偿发力，脊柱两侧肌力失衡。',
      keyPoints: [
        '坐姿保持身体居中，躯干自然挺直',
        '双脚平放地面，左右臀部均匀受力',
        '核心稳定练习：平板支撑，保持身体对称',
        '躯干两侧对称拉伸：侧弯伸展，双侧各保持15秒',
        '避免长期翘二郎腿或单侧倚靠'
      ],
      dailyTips: [
        '坐姿时双脚平放，膝盖与髋部同高',
        '避免长时间翘腿或身体歪向一侧',
        '站立时重心均匀分布在双脚',
        '定期进行游泳、瑜伽等对称性运动'
      ]
    }
  }

  const guide = postureGuideMap[msg] || {
    problem: '姿态异常',
    mechanism: '长期不良姿势导致肌肉力量失衡。',
    keyPoints: ['保持自然直立姿态', '定时活动肩颈背部'],
    dailyTips: ['避免长时间固定姿势']
  }

  // 【优化】结构化Prompt，引导模型输出详细、分层的建议
  const prompt = `
你是人体姿态监测系统的健康建议助手。请根据以下检测结果，生成一段详细、实用、可直接显示在微信小程序中的姿态改善建议。

【检测结果】
- 姿态类型：${guide.problem}
- 风险等级：${riskLevel}
- 传感器电压：${piezo_v} V

【问题机制分析】
${guide.mechanism}

【关键改善要点】
${guide.keyPoints.map((p, i) => `${i + 1}. ${p}`).join('\n')}

【日常注意事项】
${guide.dailyTips.map((p, i) => `${i + 1}. ${p}`).join('\n')}

【输出要求】
请根据以上信息，生成一段完整的体态改善建议。要求如下：
1. 字数控制在300到500字，内容要充实，不要过于简短；
2. 开头用1-2句话说明当前检测到的问题和可能的原因；
3. 中间给出3-5个具体的改善动作或方法，每个动作要说明做法和频率；
4. 结尾给出2-3条日常注意事项；
5. 语气温和自然，像一位专业的康复师在给出建议；
6. 不要诊断疾病，不要使用"你可能患有""需要就医治疗"等表述；
7. 不要使用Markdown格式符号（如#、*、-），不要输出编号列表，直接用自然段落表达；
8. 内容必须针对"${guide.problem}"这一具体问题，不要使用泛泛而谈的通用建议。
`

  try {
    const response = await fetchFn('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: 'deepseek-chat',
        messages: [
          {
            role: 'system',
            content: '你是一位专业的体态健康管理顾问，拥有运动康复和人体工学背景。你为用户提供详细、具体、可执行的体态改善建议。你的回答要充实丰富，不能过于简短，每次回答至少300字。你不进行疾病诊断，只提供日常姿态改善和健康管理建议。'
          },
          {
            role: 'user',
            content: prompt
          }
        ],
        temperature: 0.7,
        max_tokens: 800
      })
    })

    const data = await response.json()

    const advice =
      data &&
      data.choices &&
      data.choices[0] &&
      data.choices[0].message &&
      data.choices[0].message.content
        ? data.choices[0].message.content.trim()
        : fallbackAdvice

    return {
      success: true,
      advice
    }
  } catch (err) {
    return {
      success: false,
      advice: fallbackAdvice,
      error: err.message
    }
  }
}
