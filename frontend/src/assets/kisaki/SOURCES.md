# 月社妃主题素材

作品：《紙の上の魔法使い / 纸上的魔法使》。角色：月社妃。
版权：© UGUISU KAGURA。原画：桐葉。

- `kisaki-background.jpg`：官方 Q&A 人气投票纪念插画。
  - 页面：https://kagura.rdy.jp/kamimaho/qa.html
  - 原图：https://kagura.rdy.jp/kamimaho/qa/images/illust.jpg
  - 用途：全窗口主题背景。原图保留，半透明与遮罩通过 CSS 实现。
- `kisaki-avatar.png`：官方角色导航头像。
  - 页面：https://kagura.rdy.jp/kamimaho/character_kisaki.html
  - 原图：https://kagura.rdy.jp/kamimaho/character/images/chara_btn_kisaki.png
  - 用途：空列表与偏好设置的主题标识。

角色图片版权归原作者和权利人所有，不属于 Bang 的 MIT 授权范围，也未声明取得重新分发授权。本界面为非官方角色主题，与作品官方无关联。
素材在构建时本地打包，运行时无需加载第三方网站。

## 原创应用图标

`../app-icon.svg` 以纸页、下载箭头、月牙与星光组成，突出下载工具的使用场景，并延续墨蓝、暖白、青绿和淡金配色。
对应 Wails 图标为仓库中的 `build/appicon.png`（1024 × 1024）；SVG 是可编辑源文件。
需要重新导出时，安装或提供 `sharp` 模块后运行 `node scripts/render-app-icon.cjs [sharp模块绝对路径]`。正常开发及 CI 构建直接使用已提交的 PNG，无需新增图片处理依赖。
