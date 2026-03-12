/**
 * ============================================================
 * Claude Code XJTU LMS Extension - Content Script
 * ============================================================
 * 内容脚本，负责：
 * 1. 检测页面类型
 * 2. 提取课件/视频信息
 * 3. 注入下载按钮
 * 4. 与background通信
 * ============================================================
 */

(function() {
    'use strict';

    // ============================================
    // 调试日志工具
    // ============================================

    const DebugLog = {
        PREFIX: '[XJTU-LMS-Content]',

        info(message, data = null) {
            const timestamp = new Date().toLocaleTimeString();
            if (data) {
                console.log(`${this.PREFIX} [${timestamp}] ${message}`, data);
            } else {
                console.log(`${this.PREFIX} [${timestamp}] ${message}`);
            }
        },

        error(message, data = null) {
            const timestamp = new Date().toLocaleTimeString();
            if (data) {
                console.error(`${this.PREFIX} [${timestamp}] ❌ ${message}`, data);
            } else {
                console.error(`${this.PREFIX} [${timestamp}] ❌ ${message}`);
            }
        },

        warn(message, data = null) {
            const timestamp = new Date().toLocaleTimeString();
            if (data) {
                console.warn(`${this.PREFIX} [${timestamp}] ⚠️ ${message}`, data);
            } else {
                console.warn(`${this.PREFIX} [${timestamp}] ⚠️ ${message}`);
            }
        },

        success(message, data = null) {
            const timestamp = new Date().toLocaleTimeString();
            if (data) {
                console.log(`${this.PREFIX} [${timestamp}] ✅ ${message}`, data);
            } else {
                console.log(`${this.PREFIX} [${timestamp}] ✅ ${message}`);
            }
        }
    };

    // ============================================
    // 配置
    // ============================================

    const CONFIG = {
        VERSION: '1.0.0',

        // 页面类型
        PAGE_TYPES: {
            COURSEWARE: 'courseware',
            LIVE_ACTIVITIES: 'live-activities',
            UNKNOWN: 'unknown'
        },

        // 选择器
        SELECTORS: {
            // 课件页面
            COURSEWARE: {
                ITEM: '.learning-activity.list-item',
                EXPAND_BTN: '.expand-collapse-attachments',
                ATTACHMENT_ROW: '.attachment-row',
                TITLE: '.activity-title a.title',
                MODULE: '.shorten-module span.ng-binding',
                SIZE: '.attachment-size span.ng-binding',
                FILE_NAME: '.file-name',
                FILE_EXT: '.file-extension'
            },
            // 直播活动页面
            LIVE_ACTIVITIES: {
                VIDEO: 'video',
                VIDEO_CONTAINER: '.video-container, .video-player',
                ACTIVITY_ITEM: '.live-activity-item, .activity-item, [ng-repeat*="activity"]',
                TITLE: '.activity-title, .title, h3, h4'
            }
        },

        // 超时配置
        TIMEOUTS: {
            WAIT_ELEMENT: 15000,
            EXPAND_DELAY: 500,
            SCAN_INTERVAL: 2000
        }
    };

    // ============================================
    // 工具函数
    // ============================================

    const Utils = {
        /**
         * 检测页面类型
         */
        detectPageType() {
            const pathname = window.location.pathname;
            if (pathname.includes('/courseware')) {
                return CONFIG.PAGE_TYPES.COURSEWARE;
            } else if (pathname.includes('/live-activities')) {
                return CONFIG.PAGE_TYPES.LIVE_ACTIVITIES;
            }
            return CONFIG.PAGE_TYPES.UNKNOWN;
        },

        /**
         * 获取课程ID
         */
        getCourseId() {
            const match = window.location.pathname.match(/\/course\/(\d+)\//);
            return match ? match[1] : null;
        },

        /**
         * 获取课程名称
         */
        getCourseName() {
            const selectors = ['.course-name', '.course-title', 'h1.title'];
            for (const sel of selectors) {
                const el = document.querySelector(sel);
                if (el?.textContent.trim()) {
                    return el.textContent.trim();
                }
            }
            return `课程${this.getCourseId()}`;
        },

        /**
         * 安全获取文本
         */
        safeGetText(element, selector, defaultValue = '') {
            try {
                const el = element?.querySelector(selector);
                return el?.textContent?.trim() || defaultValue;
            } catch {
                return defaultValue;
            }
        },

        /**
         * 延迟
         */
        delay(ms) {
            return new Promise(resolve => setTimeout(resolve, ms));
        },

        /**
         * 等待元素
         */
        waitForElement(selector, timeout = CONFIG.TIMEOUTS.WAIT_ELEMENT) {
            return new Promise((resolve, reject) => {
                const el = document.querySelector(selector);
                if (el) {
                    resolve(el);
                    return;
                }

                const observer = new MutationObserver(() => {
                    const el = document.querySelector(selector);
                    if (el) {
                        observer.disconnect();
                        resolve(el);
                    }
                });

                observer.observe(document.body, { childList: true, subtree: true });

                setTimeout(() => {
                    observer.disconnect();
                    reject(new Error(`等待元素超时: ${selector}`));
                }, timeout);
            });
        },

        /**
         * 清理文件名
         */
        sanitizeFilename(filename) {
            return filename
                .replace(/[<>:"/\\|?*]/g, '_')
                .replace(/\s+/g, '_')
                .substring(0, 200);
        },

        /**
         * 格式化文件大小
         */
        formatSize(bytes) {
            if (!bytes) return '未知';
            const units = ['B', 'KB', 'MB', 'GB'];
            let i = 0;
            while (bytes >= 1024 && i < units.length - 1) {
                bytes /= 1024;
                i++;
            }
            return `${bytes.toFixed(2)} ${units[i]}`;
        },

        /**
         * 格式化时长
         */
        formatDuration(seconds) {
            if (!seconds || seconds <= 0) return '00:00';
            const m = Math.floor(seconds / 60);
            const s = Math.floor(seconds % 60);
            return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
        },

        /**
         * 发送消息到background
         */
        async sendMessage(type, data) {
            DebugLog.info(`发送消息: ${type}`, data);
            return new Promise((resolve, reject) => {
                chrome.runtime.sendMessage({ type, data }, (response) => {
                    if (chrome.runtime.lastError) {
                        DebugLog.error(`消息发送失败: ${chrome.runtime.lastError.message}`);
                        reject(new Error(chrome.runtime.lastError.message));
                    } else {
                        DebugLog.success(`收到响应: ${type}`, response);
                        resolve(response);
                    }
                });
            });
        }
    };

    // ============================================
    // 课件提取器
    // ============================================

    const CoursewareExtractor = {
        SELECTORS: CONFIG.SELECTORS.COURSEWARE,

        async expandAttachments(container) {
            try {
                const btn = container.querySelector(this.SELECTORS.EXPAND_BTN);
                if (!btn) return false;

                if (!btn.textContent.includes('收起')) {
                    btn.click();
                    await Utils.delay(CONFIG.TIMEOUTS.EXPAND_DELAY);
                    return true;
                }
                return false;
            } catch {
                return false;
            }
        },

        getCoursewareInfo(container) {
            return {
                name: Utils.safeGetText(container, this.SELECTORS.TITLE, '未命名课件'),
                module: Utils.safeGetText(container, this.SELECTORS.MODULE)
            };
        },

        getUploadInfo(attachmentRow) {
            try {
                if (typeof angular === 'undefined') return null;
                const scope = angular.element(attachmentRow).scope();
                return scope?.upload || null;
            } catch {
                return null;
            }
        },

        async getDownloadUrl(uploadId) {
            return new Promise((resolve, reject) => {
                const xhr = new XMLHttpRequest();
                xhr.open('HEAD', `/api/uploads/${uploadId}/blob`, true);
                xhr.timeout = 10000;

                xhr.onload = function() {
                    if (xhr.status === 200 && xhr.responseURL) {
                        resolve(xhr.responseURL);
                    } else {
                        reject(new Error(`HTTP ${xhr.status}`));
                    }
                };

                xhr.onerror = () => reject(new Error('网络错误'));
                xhr.ontimeout = () => reject(new Error('请求超时'));
                xhr.send();
            });
        },

        async fetchAllAttachments(container) {
            const info = this.getCoursewareInfo(container);
            const rows = container.querySelectorAll(this.SELECTORS.ATTACHMENT_ROW);

            if (rows.length === 0) {
                return [{
                    ...info,
                    fileName: '',
                    downloadUrl: null,
                    hasDownload: false,
                    error: '未找到附件'
                }];
            }

            const attachments = [];

            for (const row of rows) {
                const fileName = Utils.safeGetText(row, this.SELECTORS.FILE_NAME) +
                               Utils.safeGetText(row, this.SELECTORS.FILE_EXT);
                const size = Utils.safeGetText(row, this.SELECTORS.SIZE);
                const uploadInfo = this.getUploadInfo(row);

                if (!uploadInfo?.id) {
                    attachments.push({
                        ...info,
                        fileName,
                        size,
                        downloadUrl: null,
                        hasDownload: false,
                        error: '未找到文件信息'
                    });
                    continue;
                }

                try {
                    const downloadUrl = await this.getDownloadUrl(uploadInfo.id);
                    attachments.push({
                        ...info,
                        fileName: uploadInfo.name || fileName,
                        size,
                        downloadUrl,
                        hasDownload: true,
                        allowDownload: uploadInfo.allow_download || false
                    });
                } catch (e) {
                    attachments.push({
                        ...info,
                        fileName,
                        size,
                        downloadUrl: null,
                        hasDownload: false,
                        error: e.message
                    });
                }
            }

            return attachments;
        }
    };

    // ============================================
    // 视频提取器
    // ============================================

    const VideoExtractor = {
        SELECTORS: CONFIG.SELECTORS.LIVE_ACTIVITIES,

        /**
         * 检查URL是否为视频相关URL（包括 .mp4 和视频 API 端点）
         */
        isVideoUrl(url) {
            if (!url) return false;
            // 匹配 .mp4 结尾的 URL
            if (url.includes('.mp4')) return true;
            // 匹配 rms-v5 的视频 API 端点
            if (url.includes('rms-v5.xjtu.edu.cn') && url.includes('/videos/')) return true;
            // 匹配 review-class 的 URL
            if (url.includes('review-class.xjtu.edu.cn')) return true;
            return false;
        },

        /**
         * 检查URL是否为真正的预览链接（不可下载）
         * 只有包含特定预览参数的才是预览链接
         */
        isPreviewUrl(url) {
            if (!url) return false;
            const lowerUrl = url.toLowerCase();
            // 只有包含这些特定预览参数的才是真正的预览链接
            return lowerUrl.includes('/preview?') ||
                   lowerUrl.includes('previewtoken=') ||
                   lowerUrl.includes('/play?') ||
                   lowerUrl.includes('playback_token=');
        },

        /**
         * 尝试跟随重定向获取真实的视频下载URL
         * rms-v5.xjtu.edu.cn 的链接可能会重定向到真正的 CDN 链接
         */
        async resolveRedirectUrl(url) {
            DebugLog.info(`尝试解析重定向URL: ${url.substring(0, 80)}...`);

            // 如果 URL 已经包含签名参数，直接返回
            if (url.includes('X-Amz-Signature') || url.includes('response-content-disposition=attachment')) {
                DebugLog.success(`URL已包含签名参数，直接返回`);
                return url;
            }

            // 发送 HEAD 请求跟随重定向
            try {
                const xhr = new XMLHttpRequest();
                const resolvedUrl = await new Promise((resolve, reject) => {
                    xhr.open('HEAD', url, true);
                    xhr.timeout = 10000;
                    xhr.onload = function() {
                        if (xhr.responseURL && xhr.responseURL !== url) {
                            DebugLog.success(`重定向到: ${xhr.responseURL.substring(0, 100)}...`);
                            resolve(xhr.responseURL);
                        } else {
                            DebugLog.warn('没有发生重定向');
                            resolve(url);
                        }
                    };
                    xhr.onerror = () => {
                        DebugLog.warn('HEAD请求失败，返回原URL');
                        resolve(url);
                    };
                    xhr.ontimeout = () => {
                        DebugLog.warn('HEAD请求超时，返回原URL');
                        resolve(url);
                    };
                    xhr.send();
                });

                return resolvedUrl;
            } catch (e) {
                DebugLog.warn(`解析重定向失败: ${e.message}`);
                return url;
            }
        },

        /**
         * 扫描视频
         * 重要：提取所有可能的视频链接，然后进行分类
         */
        async scanForVideos() {
            DebugLog.info('开始扫描视频...');
            const videos = [];

            // 方法1: 从页面脚本中提取所有可能的视频链接
            DebugLog.info('方法1: 从script标签中提取视频链接...');
            const scripts = document.querySelectorAll('script');
            DebugLog.info(`找到 ${scripts.length} 个script标签`);

            scripts.forEach((script, index) => {
                const content = script.textContent;
                if (content) {
                    // 匹配 .mp4 结尾的 URL
                    const mp4Matches = content.match(/https?:\/\/[^\s"'<>]+\.mp4[^\s"'<>]*/g);
                    if (mp4Matches) {
                        DebugLog.success(`script[${index}] 找到 ${mp4Matches.length} 个.mp4链接`);
                        mp4Matches.forEach(url => {
                            if (!videos.find(v => v.url === url)) {
                                const isPreview = this.isPreviewUrl(url);
                                DebugLog.info(`发现视频URL: ${isPreview ? '[预览]' : '[可下载]'} ${url.substring(0, 100)}...`);
                                videos.push({
                                    title: `视频${videos.length + 1}`,
                                    url: url,
                                    duration: 0,
                                    width: 0,
                                    height: 0,
                                    source: url.includes('review-class') ? 'review-class' : 'rms-v5',
                                    isPreview: isPreview,
                                    needResolve: url.includes('rms-v5.xjtu.edu.cn') && !url.includes('X-Amz-Signature')
                                });
                            }
                        });
                    }

                    // 匹配 rms-v5 的视频 API 端点 (不包含 .mp4 但包含 /videos/)
                    const rmsApiMatches = content.match(/https?:\/\/rms-v5\.xjtu\.edu\.cn[^\s"'<>]*\/videos\/[^\s"'<>]*/g);
                    if (rmsApiMatches) {
                        DebugLog.success(`script[${index}] 找到 ${rmsApiMatches.length} 个rms-v5 API链接`);
                        rmsApiMatches.forEach(url => {
                            if (!videos.find(v => v.url === url)) {
                                const isPreview = this.isPreviewUrl(url);
                                DebugLog.info(`发现API URL: ${isPreview ? '[预览]' : '[可下载]'} ${url.substring(0, 100)}...`);
                                videos.push({
                                    title: `视频${videos.length + 1}`,
                                    url: url,
                                    duration: 0,
                                    width: 0,
                                    height: 0,
                                    source: 'rms-v5-api',
                                    isPreview: isPreview,
                                    needResolve: true  // API URL 需要解析重定向
                                });
                            }
                        });
                    }
                }
            });

            // 方法2: 扫描video元素
            DebugLog.info('方法2: 扫描video元素...');
            const videoElements = document.querySelectorAll('video');
            DebugLog.info(`找到 ${videoElements.length} 个video元素`);

            for (const video of videoElements) {
                let src = video.src || video.currentSrc;

                if (!src) {
                    const source = video.querySelector('source');
                    src = source?.src;
                }

                DebugLog.info(`video元素src: ${src ? src.substring(0, 100) : '无'}...`);

                if (src && this.isVideoUrl(src)) {
                    const isPreview = this.isPreviewUrl(src);
                    let title = '未命名视频';
                    const container = video.closest('[class*="activity"], [class*="video"]');
                    if (container) {
                        const titleEl = container.querySelector(this.SELECTORS.TITLE);
                        if (titleEl) {
                            title = titleEl.textContent.trim();
                        }
                    }

                    if (!videos.find(v => v.url === src)) {
                        DebugLog.success(`添加video元素: ${isPreview ? '[预览]' : '[可下载]'} ${title}`);
                        videos.push({
                            title,
                            url: src,
                            duration: video.duration || 0,
                            width: video.videoWidth || 0,
                            height: video.videoHeight || 0,
                            source: src.includes('review-class') ? 'review-class' : 'rms-v5',
                            isPreview: isPreview,
                            needResolve: src.includes('rms-v5.xjtu.edu.cn') && !src.includes('X-Amz-Signature')
                        });
                    }
                }
            }

            // 方法3: 扫描视频链接
            DebugLog.info('方法3: 扫描a标签和source元素...');
            const links = document.querySelectorAll('a[href*=".mp4"], source, a[href*="/videos/"]');
            DebugLog.info(`找到 ${links.length} 个视频链接/source元素`);

            for (const link of links) {
                const src = link.href || link.src;
                if (src && this.isVideoUrl(src)) {
                    const isPreview = this.isPreviewUrl(src);
                    const exists = videos.find(v => v.url === src);
                    if (!exists) {
                        DebugLog.success(`添加链接元素: ${isPreview ? '[预览]' : '[可下载]'} ${link.textContent || link.title || '视频'}`);
                        videos.push({
                            title: link.textContent || link.title || '视频',
                            url: src,
                            duration: 0,
                            width: 0,
                            height: 0,
                            source: src.includes('review-class') ? 'review-class' : 'rms-v5',
                            isPreview: isPreview,
                            needResolve: src.includes('rms-v5.xjtu.edu.cn') && !src.includes('X-Amz-Signature')
                        });
                    }
                }
            }

            // 过滤掉真正的预览链接
            let downloadableVideos = videos.filter(v => !v.isPreview);

            // 如果没有可下载的，但有很多"预览"链接，尝试返回它们（可能是误判）
            if (downloadableVideos.length === 0 && videos.length > 0) {
                DebugLog.warn('所有链接都被标记为预览链接，尝试返回全部供用户判断');
                downloadableVideos = videos;
            }

            // 尝试解析 rms-v5 的重定向 URL
            DebugLog.info(`开始解析 ${downloadableVideos.filter(v => v.needResolve).length} 个需要重定向的URL...`);
            for (const video of downloadableVideos) {
                if (video.needResolve) {
                    const resolvedUrl = await this.resolveRedirectUrl(video.url);
                    if (resolvedUrl !== video.url) {
                        video.originalUrl = video.url;
                        video.url = resolvedUrl;
                        video.needResolve = false;
                        DebugLog.success(`URL已解析: ${video.title}`);
                    }
                }
            }

            DebugLog.success(`扫描完成，共找到 ${downloadableVideos.length} 个视频`);
            return downloadableVideos;
        }
    };
    // UI组件
    // ============================================

    const UI = {
        panel: null,
        button: null,

        createFloatingButton(pageType) {
            if (document.getElementById('xjtu-lms-btn')) return;

            const btn = document.createElement('button');
            btn.id = 'xjtu-lms-btn';

            const isVideo = pageType === CONFIG.PAGE_TYPES.LIVE_ACTIVITIES;
            const text = isVideo ? '🎬 获取视频' : '📥 获取课件';
            const color = isVideo ? '#9c27b0' : '#e91e63';

            btn.innerHTML = text;
            btn.style.cssText = `
                position: fixed;
                bottom: 30px;
                right: 30px;
                background: ${color};
                color: white;
                border: none;
                padding: 15px 25px;
                border-radius: 30px;
                font-size: 16px;
                font-weight: bold;
                cursor: pointer;
                box-shadow: 0 4px 15px rgba(0,0,0,0.3);
                z-index: 999999;
                transition: all 0.3s ease;
            `;

            btn.onmouseover = () => btn.style.transform = 'translateY(-3px)';
            btn.onmouseout = () => btn.style.transform = 'translateY(0)';

            this.button = btn;
            document.body.appendChild(btn);
        },

        createPanel(items, pageType, onAction) {
            if (this.panel) this.panel.remove();

            const isVideo = pageType === CONFIG.PAGE_TYPES.LIVE_ACTIVITIES;
            const downloadable = items.filter(i => i.hasDownload || i.url);

            const panel = document.createElement('div');
            panel.id = 'xjtu-lms-panel';
            this.panel = panel;

            const headerColor = isVideo ? '#9c27b0' : '#1e88e5';

            panel.innerHTML = `
                <div class="xjtu-panel-header" style="background: ${headerColor};">
                    <span class="xjtu-panel-title">
                        ${isVideo ? '🎬' : '📚'} ${isVideo ? '视频' : '课件'}下载器
                    </span>
                    <button class="xjtu-panel-close">✕</button>
                </div>
                <div class="xjtu-panel-body">
                    ${this.renderItems(items, isVideo)}
                </div>
                <div class="xjtu-panel-footer">
                    <button class="xjtu-btn xjtu-btn-primary" id="xjtu-download-all">
                        ⬇ 下载全部 (${downloadable.length})
                    </button>
                    <button class="xjtu-btn xjtu-btn-secondary" id="xjtu-copy-links">
                        📋 复制链接
                    </button>
                </div>
            `;

            document.body.appendChild(panel);
            this.bindEvents(panel, items, onAction);
        },

        renderItems(items, isVideo) {
            return items.map((item, i) => {
                const hasDownload = item.hasDownload || item.url;
                const icon = isVideo ? '🎬' : '📄';

                return `
                    <div class="xjtu-item" data-index="${i}">
                        <div class="xjtu-item-info">
                            <span class="xjtu-item-icon">${icon}</span>
                            <div class="xjtu-item-details">
                                <div class="xjtu-item-name">${item.fileName || item.title || '未命名'}</div>
                                <div class="xjtu-item-meta">
                                    ${item.size ? `📦 ${item.size}` : ''}
                                    ${item.duration ? ` ⏱ ${Utils.formatDuration(item.duration)}` : ''}
                                    ${item.width && item.height ? ` 📺 ${item.width}x${item.height}` : ''}
                                </div>
                                ${item.error ? `<div class="xjtu-item-error">❌ ${item.error}</div>` : ''}
                            </div>
                        </div>
                        <div class="xjtu-item-actions">
                            ${hasDownload
                                ? `<button class="xjtu-btn xjtu-btn-sm xjtu-btn-success xjtu-download-single" data-index="${i}">下载</button>`
                                : '<span class="xjtu-item-unavailable">❌</span>'
                            }
                        </div>
                    </div>
                `;
            }).join('');
        },

        bindEvents(panel, items, onAction) {
            // 关闭
            panel.querySelector('.xjtu-panel-close').onclick = () => panel.remove();

            // 单个下载
            panel.querySelectorAll('.xjtu-download-single').forEach(btn => {
                btn.onclick = () => {
                    const i = parseInt(btn.dataset.index);
                    const item = items[i];
                    if (item && onAction) {
                        onAction('download', item);
                    }
                };
            });

            // 下载全部
            panel.querySelector('#xjtu-download-all').onclick = () => {
                if (onAction) onAction('downloadAll', items);
            };

            // 复制链接
            panel.querySelector('#xjtu-copy-links').onclick = () => {
                if (onAction) onAction('copyLinks', items);
            };
        },

        showNotification(message, type = 'success') {
            const colors = {
                success: '#4CAF50',
                error: '#f44336',
                warn: '#ff9800'
            };

            const notification = document.createElement('div');
            notification.style.cssText = `
                position: fixed;
                top: 80px;
                right: 20px;
                background: ${colors[type] || colors.success};
                color: white;
                padding: 15px 20px;
                border-radius: 8px;
                z-index: 999999;
                font-size: 14px;
            `;
            notification.textContent = message;
            document.body.appendChild(notification);

            setTimeout(() => notification.remove(), 3000);
        }
    };

    // ============================================
    // 主应用
    // ============================================

    const App = {
        pageType: null,
        isProcessing: false,

        async init() {
            DebugLog.info('Content script 开始初始化...');
            DebugLog.info(`当前URL: ${window.location.href}`);
            DebugLog.info(`当前路径: ${window.location.pathname}`);

            this.pageType = Utils.detectPageType();
            DebugLog.info(`检测到页面类型: ${this.pageType}`);

            if (this.pageType === CONFIG.PAGE_TYPES.UNKNOWN) {
                DebugLog.warn('不支持的页面类型，跳过初始化');
                return;
            }

            // 通知background已加载
            try {
                const response = await Utils.sendMessage('content_script_loaded', {
                    pageType: this.pageType,
                    url: window.location.href
                });
                DebugLog.success('已通知 background 脚本加载完成', response);
            } catch (e) {
                DebugLog.error('通知 background 失败:', e.message);
            }

            // 创建UI
            DebugLog.info('创建浮动按钮...');
            UI.createFloatingButton(this.pageType);

            // 绑定按钮事件
            const btn = document.getElementById('xjtu-lms-btn');
            if (btn) {
                DebugLog.success('浮动按钮创建成功');
                btn.onclick = () => this.startFetch();
            } else {
                DebugLog.error('浮动按钮创建失败');
            }

            DebugLog.success('Content script 初始化完成');
        },

        async startFetch() {
            if (this.isProcessing) {
                UI.showNotification('正在处理中...', 'warn');
                return;
            }

            this.isProcessing = true;
            DebugLog.info(`开始获取内容, pageType=${this.pageType}`);

            try {
                let items = [];

                if (this.pageType === CONFIG.PAGE_TYPES.COURSEWARE) {
                    DebugLog.info('开始获取课件...');
                    items = await this.fetchCourseware();
                } else if (this.pageType === CONFIG.PAGE_TYPES.LIVE_ACTIVITIES) {
                    DebugLog.info('开始获取视频...');
                    items = await this.fetchVideos();
                }

                DebugLog.info(`获取到 ${items.length} 个项目`, items);

                if (items.length === 0) {
                    UI.showNotification('未找到可下载内容', 'warn');
                    DebugLog.warn('未找到可下载内容');
                    return;
                }

                UI.createPanel(items, this.pageType, (action, data) => this.handleAction(action, data));
                DebugLog.success('面板创建成功');

            } catch (error) {
                DebugLog.error('获取失败:', error);
                UI.showNotification('获取失败: ' + error.message, 'error');
            } finally {
                this.isProcessing = false;
            }
        },

        async fetchCourseware() {
            await Utils.waitForElement(CONFIG.SELECTORS.COURSEWARE.ITEM);
            const containers = document.querySelectorAll(CONFIG.SELECTORS.COURSEWARE.ITEM);

            const items = [];

            for (const container of containers) {
                await CoursewareExtractor.expandAttachments(container);
                const attachments = await CoursewareExtractor.fetchAllAttachments(container);
                items.push(...attachments);
            }

            // 添加文件名
            const courseName = Utils.getCourseName();
            items.forEach((item, i) => {
                item.fileName = Utils.sanitizeFilename(item.fileName || `文件${i + 1}`);
            });

            return items;
        },

        async fetchVideos() {
            const videos = await VideoExtractor.scanForVideos();

            const courseName = Utils.getCourseName();
            videos.forEach((video, i) => {
                video.fileName = Utils.sanitizeFilename(`${courseName}_${String(i + 1).padStart(2, '0')}_${video.title}.mp4`);
            });

            return videos;
        },

        async handleAction(action, data) {
            switch (action) {
                case 'download':
                    await this.downloadItem(data);
                    break;

                case 'downloadAll':
                    await this.downloadAll(data);
                    break;

                case 'copyLinks':
                    await this.copyLinks(data);
                    break;
            }
        },

        async downloadItem(item) {
            const url = item.downloadUrl || item.url;
            const filename = item.fileName || item.title;

            try {
                await Utils.sendMessage('start_download', { url, filename });
                UI.showNotification(`开始下载: ${filename}`);
            } catch (error) {
                UI.showNotification(`下载失败: ${error.message}`, 'error');
            }
        },

        async downloadAll(items) {
            const downloadable = items.filter(i => i.hasDownload || i.url);

            for (const item of downloadable) {
                await this.downloadItem(item);
                await Utils.delay(1500);
            }

            UI.showNotification(`已添加 ${downloadable.length} 个下载任务`);
        },

        async copyLinks(items) {
            const links = items
                .filter(i => i.hasDownload || i.url)
                .map(i => `${i.fileName || i.title}: ${i.downloadUrl || i.url}`)
                .join('\n');

            try {
                await navigator.clipboard.writeText(links);
                UI.showNotification('链接已复制到剪贴板');
            } catch {
                UI.showNotification('复制失败', 'error');
            }
        }
    };

    // ============================================
    // 启动
    // ============================================

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => App.init());
    } else {
        App.init();
    }

})();