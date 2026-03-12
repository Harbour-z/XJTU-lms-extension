/**
 * ============================================================
 * Claude Code XJTU LMS Extension - Background Service Worker
 * ============================================================
 * 后台服务脚本，负责：
 * 1. 管理扩展状态
 * 2. 处理下载请求
 * 3. 课程数据管理
 * 4. 与content script和popup通信
 * ============================================================
 */

// 导入API模块（在service worker中使用importScripts）
importScripts('lms-api.js');

// ============================================
// 常量配置
// ============================================

const CONFIG = {
    VERSION: '2.0.0',
    EXTENSION_NAME: 'XJTU LMS下载助手',

    // 存储键名
    STORAGE_KEYS: {
        COURSES: 'courses',
        SETTINGS: 'settings',
        DOWNLOAD_QUEUE: 'downloadQueue',
        LOGS: 'logs'
    },

    // 下载配置
    DOWNLOAD: {
        INTERVAL: 1500,
        MAX_CONCURRENT: 3,
        RETRY_COUNT: 3
    }
};

// ============================================
// 日志管理器
// ============================================

class Logger {
    static PREFIX = `[${CONFIG.EXTENSION_NAME}]`;

    static logs = [];

    static info(message, data = null) {
        const log = { timestamp: new Date().toISOString(), level: 'INFO', message, data };
        this.logs.unshift(log);
        this.trimLogs();
        console.log(this.PREFIX, message, data || '');
        this.saveLogs();
    }

    static error(message, data = null) {
        const log = { timestamp: new Date().toISOString(), level: 'ERROR', message, data };
        this.logs.unshift(log);
        this.trimLogs();
        console.error(this.PREFIX, message, data || '');
        this.saveLogs();
    }

    static warn(message, data = null) {
        const log = { timestamp: new Date().toISOString(), level: 'WARN', message, data };
        this.logs.unshift(log);
        this.trimLogs();
        console.warn(this.PREFIX, message, data || '');
        this.saveLogs();
    }

    static trimLogs() {
        if (this.logs.length > 500) {
            this.logs = this.logs.slice(0, 500);
        }
    }

    static async saveLogs() {
        try {
            await chrome.storage.local.set({ [CONFIG.STORAGE_KEYS.LOGS]: this.logs });
        } catch (e) {
            // 忽略存储错误
        }
    }

    static async loadLogs() {
        try {
            const result = await chrome.storage.local.get(CONFIG.STORAGE_KEYS.LOGS);
            this.logs = result[CONFIG.STORAGE_KEYS.LOGS] || [];
        } catch (e) {
            this.logs = [];
        }
    }

    static getLogs() {
        return this.logs;
    }

    static async clearLogs() {
        this.logs = [];
        await chrome.storage.local.remove(CONFIG.STORAGE_KEYS.LOGS);
    }
}

// ============================================
// 课程管理器
// ============================================

class CourseManager {
    constructor() {
        this.courses = [];
        this.isLoading = false;
        this.lastFetchTime = null;
    }

    /**
     * 获取用户所有课程
     */
    async fetchAllCourses(forceRefresh = false) {
        if (this.isLoading) {
            return { success: false, message: '正在加载中...' };
        }

        // 检查缓存
        if (!forceRefresh && this.courses.length > 0 && this.lastFetchTime) {
            const cacheAge = Date.now() - this.lastFetchTime;
            if (cacheAge < 5 * 60 * 1000) { // 5分钟缓存
                Logger.info('使用缓存的课程列表');
                return { success: true, courses: this.courses, fromCache: true };
            }
        }

        this.isLoading = true;

        try {
            Logger.info('开始获取课程列表...');

            // 使用API获取课程
            const courses = await LmsApi.getUserCourses(1, 100);

            if (courses && courses.length > 0) {
                this.courses = courses;
                this.lastFetchTime = Date.now();
                await this.saveCourses();

                Logger.info(`获取到 ${courses.length} 门课程`);

                return {
                    success: true,
                    courses: this.courses,
                    count: courses.length,
                    fromCache: false
                };
            } else {
                Logger.warn('未获取到课程数据');
                return {
                    success: false,
                    message: '未获取到课程数据，请确保已登录LMS系统',
                    courses: []
                };
            }
        } catch (error) {
            Logger.error('获取课程列表失败:', error.message);
            return {
                success: false,
                message: error.message,
                courses: this.courses // 返回缓存数据
            };
        } finally {
            this.isLoading = false;
        }
    }

    /**
     * 获取单个课程的资源
     */
    async getCourseResources(courseId) {
        try {
            Logger.info(`获取课程 ${courseId} 的资源...`);

            const resources = await LmsApi.getCourseResources(courseId);

            return {
                success: true,
                courseId,
                resources
            };
        } catch (error) {
            Logger.error(`获取课程 ${courseId} 资源失败:`, error.message);
            return {
                success: false,
                courseId,
                error: error.message
            };
        }
    }

    /**
     * 批量获取课程资源
     */
    async batchGetResources(courseIds, onProgress) {
        Logger.info(`开始批量获取 ${courseIds.length} 门课程的资源...`);

        const results = [];
        const total = courseIds.length;

        for (let i = 0; i < total; i++) {
            const courseId = courseIds[i];
            const result = await this.getCourseResources(courseId);
            results.push(result);

            // 发送进度通知
            if (onProgress) {
                onProgress({
                    current: i + 1,
                    total,
                    courseId,
                    progress: Math.round(((i + 1) / total) * 100)
                });
            }

            // 延迟避免请求过快
            if (i < total - 1) {
                await new Promise(resolve => setTimeout(resolve, 300));
            }
        }

        Logger.info(`批量获取完成，成功 ${results.filter(r => r.success).length}/${total}`);

        return results;
    }

    /**
     * 保存课程数据
     */
    async saveCourses() {
        try {
            await chrome.storage.local.set({
                [CONFIG.STORAGE_KEYS.COURSES]: {
                    courses: this.courses,
                    lastFetchTime: this.lastFetchTime
                }
            });
        } catch (error) {
            Logger.error('保存课程数据失败:', error.message);
        }
    }

    /**
     * 加载缓存的课程数据
     */
    async loadCourses() {
        try {
            const result = await chrome.storage.local.get(CONFIG.STORAGE_KEYS.COURSES);
            if (result && result[CONFIG.STORAGE_KEYS.COURSES]) {
                this.courses = result[CONFIG.STORAGE_KEYS.COURSES].courses || [];
                this.lastFetchTime = result[CONFIG.STORAGE_KEYS.COURSES].lastFetchTime;
            }
        } catch (error) {
            Logger.error('加载课程数据失败:', error.message);
        }
    }

    /**
     * 获取已加载的课程
     */
    getCourses() {
        return this.courses;
    }

    /**
     * 根据ID获取课程
     */
    getCourseById(courseId) {
        return this.courses.find(c => c.id === courseId || c.id === String(courseId));
    }
}

// ============================================
// 下载管理器
// ============================================

class DownloadManager {
    constructor() {
        this.activeDownloads = new Map();
        this.queue = [];
        this.isProcessing = false;
        this.completedCount = 0;
        this.failedCount = 0;
        this.settings = {};
    }

    /**
     * 初始化下载管理器
     */
    async init() {
        await this.loadSettings();
    }

    /**
     * 加载设置
     */
    async loadSettings() {
        try {
            const result = await chrome.storage.local.get(CONFIG.STORAGE_KEYS.SETTINGS);
            this.settings = result[CONFIG.STORAGE_KEYS.SETTINGS] || this.getDefaultSettings();
        } catch (error) {
            this.settings = this.getDefaultSettings();
        }
    }

    /**
     * 默认设置
     */
    getDefaultSettings() {
        return {
            downloadPath: 'XJTU_LMS',
            concurrent: 3,
            retryCount: 3,
            showNotifications: true,
            fileNameFormat: 'course_title'
        };
    }

    /**
     * 添加下载任务
     */
    async addDownload(url, filename, options = {}) {
        const downloadId = `dl_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

        // 构建完整路径
        const fullPath = this.buildFilePath(filename, options.courseName);

        const downloadItem = {
            id: downloadId,
            url,
            filename: fullPath,
            originalFilename: filename,
            status: 'pending',
            progress: 0,
            startTime: null,
            endTime: null,
            error: null,
            retries: 0,
            ...options
        };

        this.queue.push(downloadItem);
        this.processQueue();

        return downloadId;
    }

    /**
     * 构建文件路径
     */
    buildFilePath(filename, courseName = '') {
        const basePath = this.settings.downloadPath || 'XJTU_LMS';

        if (courseName) {
            const safeCourseName = this.sanitizeFilename(courseName);
            return `${basePath}/${safeCourseName}/${filename}`;
        }

        return `${basePath}/${filename}`;
    }

    /**
     * 清理文件名
     */
    sanitizeFilename(filename) {
        return filename
            .replace(/[<>:"/\\|?*]/g, '_')
            .replace(/\s+/g, '_')
            .replace(/_{2,}/g, '_')
            .substring(0, 100);
    }

    /**
     * 处理下载队列
     */
    async processQueue() {
        if (this.isProcessing) return;
        this.isProcessing = true;

        while (this.queue.length > 0) {
            const item = this.queue.shift();
            await this.executeDownload(item);
        }

        this.isProcessing = false;
    }

    /**
     * 执行下载
     */
    async executeDownload(item) {
        try {
            item.status = 'downloading';
            item.startTime = Date.now();

            const chromeDownloadId = await chrome.downloads.download({
                url: item.url,
                filename: item.filename,
                saveAs: false,
                conflictAction: 'uniquify'
            });

            item.chromeDownloadId = chromeDownloadId;
            this.activeDownloads.set(chromeDownloadId, item);

            // 通知进度更新
            this.broadcastUpdate('download_started', item);

            Logger.info(`开始下载: ${item.originalFilename}`);

        } catch (error) {
            item.status = 'error';
            item.error = error.message;
            item.endTime = Date.now();
            this.failedCount++;

            Logger.error(`下载失败: ${item.originalFilename}`, error.message);
            this.broadcastUpdate('download_error', item);
        }
    }

    /**
     * 批量添加下载任务
     */
    async addBatchDownloads(items, onProgress) {
        const results = [];
        const total = items.length;

        for (let i = 0; i < items.length; i++) {
            const item = items[i];

            if (item.url && item.filename) {
                const downloadId = await this.addDownload(
                    item.url,
                    item.filename,
                    { courseName: item.courseName }
                );

                results.push({
                    filename: item.filename,
                    downloadId,
                    success: true
                });

                // 进度回调
                if (onProgress) {
                    onProgress({
                        current: i + 1,
                        total,
                        filename: item.filename,
                        progress: Math.round(((i + 1) / total) * 100)
                    });
                }

                // 下载间隔
                await new Promise(resolve => setTimeout(resolve, CONFIG.DOWNLOAD.INTERVAL));
            }
        }

        Logger.info(`批量下载任务已添加: ${results.length}/${total}`);

        return results;
    }

    /**
     * 广播更新
     */
    broadcastUpdate(type, data) {
        chrome.runtime.sendMessage({ type, data }).catch(() => {
            // Popup可能未打开
        });
    }

    /**
     * 取消下载
     */
    async cancelDownload(downloadId) {
        try {
            await chrome.downloads.cancel(downloadId);
            const item = this.activeDownloads.get(downloadId);
            if (item) {
                item.status = 'cancelled';
                item.endTime = Date.now();
                this.broadcastUpdate('download_cancelled', item);
            }
        } catch (error) {
            Logger.error('取消下载失败:', error.message);
        }
    }

    /**
     * 获取活动下载
     */
    getActiveDownloads() {
        return Array.from(this.activeDownloads.values());
    }

    /**
     * 获取统计信息
     */
    getStats() {
        return {
            activeCount: this.activeDownloads.size,
            queueCount: this.queue.length,
            completedCount: this.completedCount,
            failedCount: this.failedCount
        };
    }
}

// ============================================
// 设置管理器
// ============================================

class SettingsManager {
    constructor() {
        this.settings = {};
    }

    async init() {
        await this.loadSettings();
    }

    getDefaultSettings() {
        return {
            downloadPath: 'XJTU_LMS',
            concurrent: 3,
            retryCount: 3,
            showNotifications: true,
            fileNameFormat: 'course_title',
            autoRefreshCourses: true,
            theme: 'light'
        };
    }

    async loadSettings() {
        try {
            const result = await chrome.storage.local.get(CONFIG.STORAGE_KEYS.SETTINGS);
            this.settings = { ...this.getDefaultSettings(), ...result[CONFIG.STORAGE_KEYS.SETTINGS] };
        } catch (error) {
            this.settings = this.getDefaultSettings();
        }
    }

    async updateSettings(newSettings) {
        this.settings = { ...this.settings, ...newSettings };
        await chrome.storage.local.set({ [CONFIG.STORAGE_KEYS.SETTINGS]: this.settings });
        return this.settings;
    }

    getSettings() {
        return this.settings;
    }
}

// ============================================
// 初始化实例
// ============================================

const courseManager = new CourseManager();
const downloadManager = new DownloadManager();
const settingsManager = new SettingsManager();

// ============================================
// 消息处理
// ============================================

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    handleMessage(message, sender).then(sendResponse);
    return true;
});

async function handleMessage(message, sender) {
    const { type, data } = message;

    // 详细日志记录
    const timestamp = new Date().toLocaleTimeString();
    console.log(`[XJTU-LMS-Background] [${timestamp}] 收到消息: ${type}`, data);

    switch (type) {
        // ========== 课程管理 ==========
        case 'fetch_courses':
            console.log(`[XJTU-LMS-Background] [${timestamp}] 处理获取课程请求, forceRefresh=${data?.forceRefresh}`);
            const coursesResult = await courseManager.fetchAllCourses(data?.forceRefresh);
            console.log(`[XJTU-LMS-Background] [${timestamp}] 课程获取结果: success=${coursesResult.success}, count=${coursesResult.courses?.length || 0}`);
            return coursesResult;

        case 'get_courses':
            console.log(`[XJTU-LMS-Background] [${timestamp}] 返回缓存的课程列表`);
            return { courses: courseManager.getCourses() };

        case 'get_course_resources':
            console.log(`[XJTU-LMS-Background] [${timestamp}] 获取课程资源: courseId=${data.courseId}`);
            const resourcesResult = await courseManager.getCourseResources(data.courseId);
            console.log(`[XJTU-LMS-Background] [${timestamp}] 课程资源结果:`, resourcesResult);
            return resourcesResult;

        case 'batch_get_resources':
            console.log(`[JTU-LMS-Background] [${timestamp}] 批量获取资源: courseIds=${data.courseIds?.join(',')}`);
            return await courseManager.batchGetResources(data.courseIds, (progress) => {
                chrome.runtime.sendMessage({ type: 'batch_progress', data: progress });
            });

        // ========== 下载管理 ==========
        case 'start_download':
            console.log(`[XJTU-LMS-Background] [${timestamp}] 开始下载: url=${data.url?.substring(0, 80)}..., filename=${data.filename}`);
            const downloadId = await downloadManager.addDownload(data.url, data.filename, data.options);
            console.log(`[XJTU-LMS-Background] [${timestamp}] 下载任务已创建: ${downloadId}`);
            return { success: true, downloadId };

        case 'batch_download':
            console.log(`[XJTU-LMS-Background] [${timestamp}] 批量下载: ${data.items?.length} 个文件`);
            return await downloadManager.addBatchDownloads(data.items, (progress) => {
                chrome.runtime.sendMessage({ type: 'batch_download_progress', data: progress });
            });

        case 'cancel_download':
            console.log(`[XJTU-LMS-Background] [${timestamp}] 取消下载: ${data.id}`);
            await downloadManager.cancelDownload(data.id);
            return { success: true };

        case 'get_downloads':
            const downloads = downloadManager.getActiveDownloads();
            const stats = downloadManager.getStats();
            console.log(`[XJTU-LMS-Background] [${timestamp}] 获取下载列表: active=${stats.activeCount}, completed=${stats.completedCount}`);
            return { downloads, stats };

        // ========== 设置管理 ==========
        case 'get_settings':
            console.log(`[XJTU-LMS-Background] [${timestamp}] 获取设置`);
            return { settings: settingsManager.getSettings() };

        case 'update_settings':
            console.log(`[XJTU-LMS-Background] [${timestamp}] 更新设置:`, data);
            const updated = await settingsManager.updateSettings(data);
            return { success: true, settings: updated };

        // ========== 日志管理 ==========
        case 'get_logs':
            console.log(`[XJTU-LMS-Background] [${timestamp}] 获取日志`);
            return { logs: Logger.getLogs() };

        case 'clear_logs':
            console.log(`[XJTU-LMS-Background] [${timestamp}] 清除日志`);
            await Logger.clearLogs();
            return { success: true };

        // ========== 登录状态 ==========
        case 'check_login':
            console.log(`[XJTU-LMS-Background] [${timestamp}] 检查登录状态`);
            const isLoggedIn = await LmsApi.checkLoginStatus();
            console.log(`[XJTU-LMS-Background] [${timestamp}] 登录状态: ${isLoggedIn}`);
            return { isLoggedIn };

        // ========== Content Script 加载通知 ==========
        case 'content_script_loaded':
            console.log(`[XJTU-LMS-Background] [${timestamp}] Content script 已加载: pageType=${data?.pageType}, url=${data?.url}`);
            return { received: true, scripts: [] };

        // ========== 视频URL网络监听 ==========
        case 'get_captured_video_url':
            console.log(`[XJTU-LMS-Background] [${timestamp}] 获取捕获的视频URL: activityId=${data?.activityId}`);
            const capturedUrl = videoUrlInterceptor.getCapturedUrl(data?.activityId);
            console.log(`[XJTU-LMS-Background] [${timestamp}] 捕获的URL: ${capturedUrl?.substring(0, 80) || '无'}`);
            return { url: capturedUrl };

        case 'get_all_captured_urls':
            console.log(`[XJTU-LMS-Background] [${timestamp}] 获取所有捕获的视频URL`);
            const allUrls = videoUrlInterceptor.getAllCapturedUrls();
            console.log(`[XJTU-LMS-Background] [${timestamp}] 捕获的URL数量: ${Object.keys(allUrls).length}`);
            return { urls: allUrls };

        case 'clear_captured_urls':
            console.log(`[XJTU-LMS-Background] [${timestamp}] 清除捕获的视频URL缓存`);
            videoUrlInterceptor.clearCache();
            return { success: true };

        case 'open_activity_detail_page':
            console.log(`[XJTU-LMS-Background] [${timestamp}] 打开活动详情页: courseId=${data?.courseId}, activityId=${data?.activityId}`);
            const detailUrl = `https://lms.xjtu.edu.cn/course/${data?.courseId}#/live-activities/${data?.activityId}/detail`;
            const tab = await chrome.tabs.create({ url: detailUrl, active: false });
            console.log(`[XJTU-LMS-Background] [${timestamp}] 已打开tab: ${tab.id}`);
            return { tabId: tab.id, url: detailUrl };

        case 'close_tab':
            console.log(`[XJTU-LMS-Background] [${timestamp}] 关闭tab: ${data?.tabId}`);
            if (data?.tabId) {
                await chrome.tabs.remove(data.tabId);
            }
            return { success: true };

        case 'wait_for_video_url':
            console.log(`[XJTU-LMS-Background] [${timestamp}] 等待视频URL: activityId=${data?.activityId}, timeout=${data?.timeout || 10000}`);
            const activityId = data?.activityId;
            const timeout = data?.timeout || 10000;
            const startTime = Date.now();

            return new Promise((resolve) => {
                const checkInterval = setInterval(() => {
                    const url = videoUrlInterceptor.getCapturedUrl(activityId);
                    if (url) {
                        clearInterval(checkInterval);
                        console.log(`[XJTU-LMS-Background] [${timestamp}] 等待成功，获取到URL`);
                        resolve({ success: true, url });
                    } else if (Date.now() - startTime > timeout) {
                        clearInterval(checkInterval);
                        console.log(`[XJTU-LMS-Background] [${timestamp}] 等待超时`);
                        resolve({ success: false, error: '等待超时' });
                    }
                }, 500);
            });

        default:
            console.warn(`[XJTU-LMS-Background] [${timestamp}] 未知消息类型: ${type}`);
            return { error: `未知消息类型: ${type}` };
    }
}

// ============================================
// 下载事件监听
// ============================================

chrome.downloads.onChanged.addListener((delta) => {
    const item = downloadManager.activeDownloads.get(delta.id);

    if (!item) return;

    if (delta.state) {
        if (delta.state.current === 'complete') {
            item.status = 'complete';
            item.endTime = Date.now();
            item.progress = 100;
            downloadManager.completedCount++;

            Logger.info(`下载完成: ${item.originalFilename}`);
            downloadManager.broadcastUpdate('download_complete', item);
            downloadManager.activeDownloads.delete(delta.id);

            // 显示通知
            if (downloadManager.settings.showNotifications) {
                chrome.notifications.create({
                    type: 'basic',
                    iconUrl: 'icons/icon48.png',
                    title: '下载完成',
                    message: item.originalFilename
                });
            }

        } else if (delta.state.current === 'interrupted') {
            item.status = 'interrupted';
            item.error = delta.error?.current || '下载中断';

            Logger.warn(`下载中断: ${item.originalFilename}`, item.error);
            downloadManager.broadcastUpdate('download_interrupted', item);
        }
    }

    if (delta.bytesReceived && delta.totalBytes) {
        item.progress = Math.round((delta.bytesReceived.current / delta.totalBytes.current) * 100);
        downloadManager.broadcastUpdate('download_progress', item);
    }
});

// ============================================
// 网络请求拦截器 - 监听 rms-v5.xjtu.edu.cn 请求
// ============================================

const NetworkInterceptor = {
    capturedResources: new Map(),

    startListening() {
        console.log('[NetworkInterceptor] 启动网络请求监听...');

        // 监听 rms-v5 的请求
        chrome.webRequest.onBeforeRequest.addListener(
            (details) => {
                const { url, requestId } = details;
                if (url.includes('/preview?') || url.includes('/captures/')) {
                    console.log(`[NetworkInterceptor] 检测到 preview 请求: ${url.substring(0, 80)}...`);
                    this.capturedResources.set(requestId, {
                        originalUrl: url,
                        requestId,
                        timestamp: Date.now(),
                        redirects: [],
                        finalUrl: null,
                        downloadUrl: null
                    });
                }
            },
            { urls: ['*://rms-v5.xjtu.edu.cn/*'] }
        );

        // 监听重定向
        chrome.webRequest.onBeforeRedirect.addListener(
            (details) => {
                const { url, redirectUrl, requestId } = details;
                console.log(`[NetworkInterceptor] 重定向: ${url.substring(0, 60)} -> ${redirectUrl.substring(0, 60)}`);

                const resource = this.capturedResources.get(requestId);
                if (resource) {
                    resource.redirects.push({ from: url, to: redirectUrl });
                    resource.finalUrl = redirectUrl;

                    // 检查是否重定向到 review-class 的 mp4
                    if (redirectUrl.includes('review-class.xjtu.edu.cn') && redirectUrl.includes('.mp4')) {
                        console.log(`[NetworkInterceptor] ✓ 捕获到下载链接!`);
                        resource.downloadUrl = redirectUrl;

                        // 广播找到的下载链接
                        chrome.runtime.sendMessage({
                            type: 'video_url_captured',
                            data: {
                                downloadUrl: redirectUrl,
                                originalUrl: resource.originalUrl
                            }
                        }).catch(() => {});
                    }
                }
            },
            { urls: ['*://rms-v5.xjtu.edu.cn/*', '*://review-class.xjtu.edu.cn/*'] }
        );

        console.log('[NetworkInterceptor] 监听器已启动');
    },

    getCapturedResources() {
        const resources = [];
        for (const [id, res] of this.capturedResources) {
            if (Date.now() - res.timestamp > 60000) {
                this.capturedResources.delete(id);
                continue;
            }
            if (res.downloadUrl) {
                resources.push(res);
            }
        }
        return resources;
    }
};

NetworkInterceptor.startListening();

// ============================================
// 标签页更新监听
// ============================================

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.status === 'complete' && tab.url?.includes('lms.xjtu.edu.cn')) {
        // 更新扩展图标
        chrome.action.setBadgeText({ tabId, text: '✓' });
        chrome.action.setBadgeBackgroundColor({ tabId, color: '#4CAF50' });
    }
});

// ============================================
// 安装/更新处理
// ============================================

chrome.runtime.onInstalled.addListener(async (details) => {
    Logger.info(`扩展已${details.reason} v${CONFIG.VERSION}`);

    // 初始化各模块
    await Logger.loadLogs();
    await courseManager.loadCourses();
    await downloadManager.init();
    await settingsManager.init();

    // 启动网络监听器
    videoUrlInterceptor.start();

    // 显示欢迎通知
    if (details.reason === 'install') {
        chrome.notifications.create({
            type: 'basic',
            iconUrl: 'icons/icon128.png',
            title: '西安交大LMS下载助手已安装',
            message: '点击扩展图标开始使用',
            buttons: [{ title: '查看使用说明' }]
        });
    }
});

// ============================================
// 视频URL网络监听器
// ============================================

class VideoUrlInterceptor {
    constructor() {
        this.capturedUrls = new Map();
        this.pendingRequests = new Map();
    }

    start() {
        chrome.webRequest.onBeforeRequest.addListener(
            (details) => this.onBeforeRequest(details),
            { urls: ['https://rms-v5.xjtu.edu.cn/*'] },
            ['requestBody']
        );

        chrome.webRequest.onCompleted.addListener(
            (details) => this.onCompleted(details),
            { urls: ['https://rms-v5.xjtu.edu.cn/*'] }
        );

        chrome.webRequest.onBeforeRedirect.addListener(
            (details) => this.onBeforeRedirect(details),
            { urls: ['https://rms-v5.xjtu.edu.cn/*'] }
        );

        chrome.webRequest.onHeadersReceived.addListener(
            (details) => this.onHeadersReceived(details),
            { urls: ['https://*.xjtu.edu.cn/*'] },
            ['responseHeaders']
        );

        Logger.info('视频URL网络监听器已启动');
    }

    onBeforeRequest(details) {
        const url = details.url;
        const requestId = details.requestId;

        if (url.includes('/videos/') || url.includes('.mp4')) {
            Logger.info(`[网络监听] 捕获请求: ${url.substring(0, 100)}...`);

            this.pendingRequests.set(requestId, {
                url: url,
                startTime: Date.now(),
                tabId: details.tabId
            });
        }
    }

    onBeforeRedirect(details) {
        const requestId = details.requestId;
        const redirectUrl = details.redirectUrl;

        if (redirectUrl && (redirectUrl.includes('.mp4') || redirectUrl.includes('X-Amz-Signature'))) {
            Logger.success(`[网络监听] 捕获重定向: ${redirectUrl.substring(0, 100)}...`);

            const pending = this.pendingRequests.get(requestId);
            const activityId = this.extractActivityId(details.url) || this.extractActivityId(redirectUrl);

            if (activityId) {
                this.capturedUrls.set(activityId, {
                    originalUrl: details.url,
                    redirectUrl: redirectUrl,
                    capturedAt: Date.now(),
                    tabId: details.tabId
                });
                Logger.success(`[网络监听] 已缓存活动 ${activityId} 的视频URL`);
            }

            this.pendingRequests.delete(requestId);
        }
    }

    onCompleted(details) {
        const requestId = details.requestId;
        const url = details.url;

        if (url.includes('.mp4') || url.includes('X-Amz-Signature')) {
            Logger.success(`[网络监听] 请求完成: ${url.substring(0, 100)}...`);

            const activityId = this.extractActivityId(url);

            if (activityId) {
                this.capturedUrls.set(activityId, {
                    url: url,
                    capturedAt: Date.now(),
                    tabId: details.tabId
                });
                Logger.success(`[网络监听] 已缓存活动 ${activityId} 的视频URL`);
            }
        }

        this.pendingRequests.delete(requestId);
    }

    onHeadersReceived(details) {
        const url = details.url;
        const headers = details.responseHeaders;

        if (url.includes('.mp4') || url.includes('X-Amz-Signature')) {
            const contentDisposition = headers?.find(h =>
                h.name.toLowerCase() === 'content-disposition'
            );

            if (contentDisposition?.value?.includes('attachment')) {
                Logger.success(`[网络监听] 发现可下载视频: ${url.substring(0, 100)}...`);

                const activityId = this.extractActivityId(url);
                if (activityId) {
                    this.capturedUrls.set(activityId, {
                        url: url,
                        contentDisposition: contentDisposition.value,
                        capturedAt: Date.now(),
                        tabId: details.tabId
                    });
                }
            }
        }
    }

    extractActivityId(url) {
        const patterns = [
            /live-activities\/(\d+)/,
            /activity_id=(\d+)/,
            /activityId=(\d+)/,
            /\/(\d{6,})\//
        ];

        for (const pattern of patterns) {
            const match = url.match(pattern);
            if (match) return match[1];
        }

        return null;
    }

    getCapturedUrl(activityId) {
        const cached = this.capturedUrls.get(String(activityId));
        if (cached) {
            return cached.redirectUrl || cached.url;
        }
        return null;
    }

    getAllCapturedUrls() {
        const result = {};
        this.capturedUrls.forEach((value, key) => {
            result[key] = value.redirectUrl || value.url;
        });
        return result;
    }

    clearCache() {
        this.capturedUrls.clear();
        Logger.info('[网络监听] 缓存已清空');
    }
}

const videoUrlInterceptor = new VideoUrlInterceptor();

// ============================================
// 启动
// ============================================

console.log(`[${CONFIG.EXTENSION_NAME}] Background service worker started v${CONFIG.VERSION}`);