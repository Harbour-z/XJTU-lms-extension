# XJTU-lms-extension


一款专为西安交通大学LMS系统设计的浏览器扩展，支持一键下载课件和录播视频，无需油猴脚本管理器。

## 功能特性

- **课件下载**：批量下载课程课件附件（PPT、PDF、Word等）
- **视频下载**：下载直播活动录播视频
- **图形化界面**：直观的弹窗界面，一键操作
- **脚本管理**：支持添加自定义脚本，可视化开关控制
- **下载管理**：查看下载队列、进度、历史记录
- **设置中心**：自定义下载路径、文件名格式、并发数等

## 支持的浏览器

- Google Chrome 88+
- Microsoft Edge 88+
- 其他基于Chromium的浏览器

## 安装方法

### 方法一：开发者模式加载（推荐用于测试）

#### Chrome浏览器

1. 下载扩展源码或克隆仓库
2. 打开 Chrome，访问 `chrome://extensions/`
3. 开启右上角的"开发者模式"
4. 点击"加载已解压的扩展程序"
5. 选择 `claudecode-xjtu-lms-extension` 文件夹
6. 扩展安装完成，图标出现在工具栏

#### Edge浏览器

1. 下载扩展源码或克隆仓库
2. 打开 Edge，访问 `edge://extensions/`
3. 开启左侧的"开发人员模式"
4. 点击"加载解压缩的扩展"
5. 选择 `claudecode-xjtu-lms-extension` 文件夹
6. 扩展安装完成

### 方法二：CRX文件安装

1. 在扩展管理页面，点击"打包扩展程序"
2. 选择扩展目录
3. 生成 `.crx` 文件
4. 将 `.crx` 文件拖拽到扩展管理页面安装

## 使用说明

### 基本使用

1. 登录西安交大LMS系统：https://lms.xjtu.edu.cn
2. 进入课程的"课件"或"直播活动"页面
3. 点击浏览器工具栏的扩展图标
4. 在弹出的面板中点击"获取下载列表"
5. 选择需要下载的文件，点击下载

### 页面类型识别

| 页面类型 | URL模式 | 功能 |
|---------|---------|------|
| 课件页面 | `/course/*/courseware*` | 下载课件附件 |
| 直播活动页面 | `/course/*/live-activities*` | 下载录播视频 |

### 设置选项

点击扩展图标 → 设置按钮（齿轮图标）进入设置页面：

- **下载路径**：设置默认保存目录
- **文件名格式**：选择命名规则
- **并发数**：同时下载数量（1-5）
- **重试次数**：下载失败后重试次数
- **通知**：开启/关闭下载完成通知

### 脚本管理

支持导入UserScript格式的脚本：

1. 进入设置 → 脚本管理
2. 点击"添加脚本"或"导入脚本"
3. 配置脚本名称、匹配规则、代码
4. 启用/禁用脚本

## 项目结构

```
claudecode-xjtu-lms-extension/
├── manifest.json          # 扩展配置文件
├── background.js          # 后台服务脚本
├── content.js             # 内容脚本（注入页面）
├── popup.html             # 弹窗界面
├── popup.css              # 弹窗样式
├── popup.js               # 弹窗逻辑
├── options.html           # 设置页面
├── options.css            # 设置样式
├── options.js             # 设置逻辑
├── css/
│   └── content.css        # 内容脚本样式
├── icons/
│   ├── icon16.png
│   ├── icon32.png
│   ├── icon48.png
│   └── icon128.png
└── README.md              # 本文件
```

## 打包发布

### 生成CRX文件

```bash
# 在Chrome扩展管理页面
# 1. 开启开发者模式
# 2. 点击"打包扩展程序"
# 3. 选择扩展目录
# 4. 生成 .crx 和 .pem 文件
```

### 发布到Chrome Web Store

1. 注册Chrome Web Store开发者账号（需支付$5）
2. 访问 [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/developer/dashboard)
3. 点击"添加新项"
4. 上传ZIP压缩包（包含所有扩展文件）
5. 填写商店信息、截图、隐私政策等
6. 提交审核

### 发布到Edge Add-ons

1. 注册Microsoft合作伙伴中心账号
2. 访问 [Microsoft Edge Add-ons](https://partner.microsoft.com/dashboard/microsoftedge/)
3. 点击"新建扩展"
4. 上传ZIP压缩包
5. 填写详细信息
6. 提交审核

## 开发指南

### 修改代码后重新加载

1. 修改源代码
2. 访问扩展管理页面
3. 点击扩展卡片上的刷新按钮

### 调试方法

- **后台脚本**：扩展管理页面 → 点击"service worker"
- **内容脚本**：在目标页面打开开发者工具 → Console
- **弹窗**：右键点击扩展图标弹窗 → 检查

### 关键API

```javascript
// 发送消息到后台
chrome.runtime.sendMessage({ type: 'action', data: {} });

// 监听消息
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {});

// 存储数据
chrome.storage.local.set({ key: value });
chrome.storage.local.get(['key']);

// 下载文件
chrome.downloads.download({ url, filename });
```

## 常见问题

### Q: 扩展图标显示数字是什么意思？
A: 表示当前页面可用的脚本数量。

### Q: 下载失败怎么办？
A: 检查网络连接，确认登录状态，查看日志获取详细错误信息。

### Q: 如何更新扩展？
A: 在扩展管理页面点击刷新，或重新加载扩展目录。

### Q: 支持Firefox吗？
A: 当前版本基于Manifest V3，Firefox支持有限。可修改为Manifest V2后使用。

## 法律声明

**本扩展仅供个人学习使用，严禁用于任何商业用途或未经授权的内容传播。**

使用本扩展下载的课件资料受版权保护，请遵守以下规定：
- 禁止上传到公开平台
- 禁止用于商业目的
- 禁止篡改版权信息
- 仅限个人学习备份使用

使用本扩展即表示您同意遵守上述条款。因违反规定造成的任何法律后果，由使用者自行承担。

## 技术支持

- 问题反馈：[GitHub Issues](https://github.com/xjtu-lms-downloader/issues)
- 使用文档：[Wiki](https://github.com/xjtu-lms-downloader/wiki)

## 更新日志

### v1.0.0
- 初始版本发布
- 支持课件下载
- 支持视频下载
- 图形化界面
- 脚本管理功能
- 下载管理功能

---

**作者**: Claude Code
**版本**: 1.0.0
**许可证**: MIT