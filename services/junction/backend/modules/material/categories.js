const CATEGORIES = ['计算与开发板', '视觉与相机', '机器人平台', '电机与驱动', '音频与交互', '工具与工位', '存储与配件', '其他设备']
// Existing catalog remains intact. An explicit administrator choice always wins.
function categoryFor(model) {
  if (CATEGORIES.includes(model.category)) return model.category
  const name = model.name || ''
  if (/开发工具|开发板|微控制器/i.test(name)) return CATEGORIES[0]
  if (/相机|摄像头|全景相机|双目|雷达/.test(name)) return CATEGORIES[1]
  if (/机械臂|机器人|机器狗|底盘/.test(name)) return CATEGORIES[2]
  if (/电机|舵机|执行模块/.test(name)) return CATEGORIES[3]
  if (/麦克风|扬声器|显示屏|眼镜/.test(name)) return CATEGORIES[4]
  if (/工具|工位|电源|打印机/.test(name)) return CATEGORIES[5]
  if (/存储|读卡|备份盘/.test(name)) return CATEGORIES[6]
  return CATEGORIES[7]
}
module.exports = { CATEGORIES, categoryFor }
