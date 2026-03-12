/**
 * ============================================================
 * Claude Code XJTU LMS Extension - Popup Script v2.0
 * ============================================================
 * 弹窗脚本，负责：
 * 1. 课程列表展示
 * 2. 批量选择下载
 * 3. 下载队列管理
 * 4. 用户交互
 * ============================================================
 */

// ============================================
// 调试日志工具
// ============================================

const DebugLog = {
    PREFIX: '[XJTU-LMS-Popup]',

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
// 工具函数
// ============================================

const Utils = {
    async sendMessage(type, data = {}) {
        DebugLog.info(`发送消息: ${type}`, data);
        return new Promise((resolve, reject) => {
            chrome.runtime.sendMessage({ type, data }, (response) => {
                if (chrome.runtime.lastError) {
                    DebugLog.error(`消息发送失败: ${type}`, chrome.runtime.lastError.message);
                    reject(new Error(chrome.runtime.lastError.message));
                } else {
                    DebugLog.success(`收到响应: ${type}`, response);
                    resolve(response);
                }
            });
        });
    },

    delay(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    },

    escapeHtml(text) {
        if (!text) return '';
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    },

    formatSize(bytes) {
        if (!bytes) return '未知';
        const units = ['B', 'KB', 'MB', 'GB'];
        let i = 0;
        while (bytes >= 1024 && i < units.length - 1) {
            bytes /= 1024;
            i++;
        }
        return `${bytes.toFixed(1)} ${units[i]}`;
    },

    formatDuration(seconds) {
        if (!seconds || seconds <= 0) return '00:00';
        const m = Math.floor(seconds / 60);
        const s = Math.floor(seconds % 60);
        return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
    }
};

// ============================================
// 状态管理
// ============================================

const AppState = {
    courses: [],
    selectedCourses: new Set(),
    currentTab: 'courses',
    isLoading: false,
    downloadQueue: [],
    settings: {}
};

// ============================================
// UI管理器
// ============================================

class UIManager {
    constructor() {
        this.elements = {};
        this.currentCourseDetail = null;
    }

    /**
     * 初始化
     */
    async init() {
        DebugLog.info('开始初始化 Popup...');
        this.cacheElements();
        this.bindEvents();
        await this.loadSettings();
        DebugLog.info('设置加载完成:', AppState.settings);
        await this.loadCourses();
        DebugLog.info('Popup 初始化完成');
    }

    /**
     * 缓存DOM元素
     */
    cacheElements() {
        DebugLog.info('缓存 DOM 元素...');
        this.elements = {
            // 导航
            tabBtns: document.querySelectorAll('.tab-btn'),
            tabContents: document.querySelectorAll('.tab-content'),

            // 头部按钮
            btnRefresh: document.getElementById('btn-refresh'),
            btnSettings: document.getElementById('btn-settings'),

            // 状态
            statusBar: document.getElementById('status-bar'),
            statusMessage: document.getElementById('status-message'),

            // 筛选
            searchInput: document.getElementById('search-input'),
            filterSelect: document.getElementById('filter-select'),

            // 批量操作
            batchActions: document.getElementById('batch-actions'),
            selectAll: document.getElementById('select-all'),
            selectedCount: document.getElementById('selected-count'),
            btnBatchDownload: document.getElementById('btn-batch-download'),

            // 列表
            courseList: document.getElementById('course-list'),
            downloadList: document.getElementById('download-list'),

            // 加载状态
            loadingOverlay: document.getElementById('loading-overlay'),
            loadingText: document.getElementById('loading-text'),

            // 空状态
            emptyState: document.getElementById('empty-state'),
            btnRetry: document.getElementById('btn-retry'),

            // 下载统计
            statActive: document.getElementById('stat-active'),
            statCompleted: document.getElementById('stat-completed'),
            statFailed: document.getElementById('stat-failed'),

            // 模态框
            courseModal: document.getElementById('course-modal'),
            modalCourseName: document.getElementById('modal-course-name'),
            modalCourseId: document.getElementById('modal-course-id'),
            modalTeacher: document.getElementById('modal-teacher'),
            modalCoursewareCount: document.getElementById('modal-courseware-count'),
            modalVideoCount: document.getElementById('modal-video-count'),
            modalResourceList: document.getElementById('modal-resource-list'),
            modalClose: document.getElementById('modal-close'),
            modalDownloadAll: document.getElementById('modal-download-all'),
            modalDownloadSelected: document.getElementById('modal-download-selected'),
            selectedResourceCount: document.getElementById('selected-resource-count'),

            // 进度提示
            progressToast: document.getElementById('progress-toast'),
            progressTitle: document.getElementById('progress-title'),
            progressPercent: document.getElementById('progress-percent'),
            progressFill: document.getElementById('progress-fill')
        };
    }

    /**
     * 绑定事件
     */
    bindEvents() {
        // 标签切换
        this.elements.tabBtns.forEach(btn => {
            btn.addEventListener('click', () => this.switchTab(btn.dataset.tab));
        });

        // 刷新按钮
        this.elements.btnRefresh?.addEventListener('click', () => {
            this.loadCourses(true);
        });

        // 设置按钮
        this.elements.btnSettings?.addEventListener('click', () => {
            chrome.runtime.openOptionsPage();
        });

        // 搜索
        this.elements.searchInput?.addEventListener('input', (e) => {
            this.filterCourses(e.target.value);
        });

        // 筛选
        this.elements.filterSelect?.addEventListener('change', (e) => {
            this.filterCoursesByType(e.target.value);
        });

        // 全选
        this.elements.selectAll?.addEventListener('change', (e) => {
            this.toggleSelectAll(e.target.checked);
        });

        // 批量下载
        this.elements.btnBatchDownload?.addEventListener('click', () => {
            this.batchDownloadSelected();
        });

        // 重试
        this.elements.btnRetry?.addEventListener('click', () => {
            this.loadCourses(true);
        });

        // 模态框关闭
        this.elements.modalClose?.addEventListener('click', () => {
            this.closeModal();
        });

        // 模态框外部点击关闭
        this.elements.courseModal?.addEventListener('click', (e) => {
            if (e.target === this.elements.courseModal) {
                this.closeModal();
            }
        });

        // 下载全部
        this.elements.modalDownloadAll?.addEventListener('click', () => {
            this.downloadAllResources();
        });

        // 下载选中
        this.elements.modalDownloadSelected?.addEventListener('click', () => {
            this.downloadSelectedResources();
        });
    }

    /**
     * 切换标签
     */
    switchTab(tabName) {
        AppState.currentTab = tabName;

        this.elements.tabBtns.forEach(btn => {
            btn.classList.toggle('active', btn.dataset.tab === tabName);
        });

        this.elements.tabContents.forEach(content => {
            content.classList.toggle('active', content.id === `tab-${tabName}`);
        });

        if (tabName === 'downloads') {
            this.loadDownloads();
        }
    }

    /**
     * 加载设置
     */
    async loadSettings() {
        try {
            const response = await Utils.sendMessage('get_settings');
            AppState.settings = response?.settings || {};
        } catch (error) {
            console.error('加载设置失败:', error);
        }
    }

    /**
     * 加载课程列表
     */
    async loadCourses(forceRefresh = false) {
        if (AppState.isLoading) {
            DebugLog.warn('已在加载中，跳过重复请求');
            return;
        }

        AppState.isLoading = true;
        this.showLoading('正在加载课程列表...');
        this.hideEmpty();

        DebugLog.info(`开始加载课程列表, forceRefresh=${forceRefresh}`);

        try {
            const response = await Utils.sendMessage('fetch_courses', { forceRefresh });
            DebugLog.info('课程列表响应:', response);

            if (response.success && response.courses?.length > 0) {
                AppState.courses = response.courses;
                this.renderCourseList(AppState.courses);
                this.showStatus(`已加载 ${response.courses.length} 门课程`, 'success');
                DebugLog.success(`成功加载 ${response.courses.length} 门课程`);
            } else {
                AppState.courses = response.courses || [];
                if (AppState.courses.length === 0) {
                    this.showEmpty();
                    DebugLog.warn('课程列表为空');
                } else {
                    this.renderCourseList(AppState.courses);
                }
                this.showStatus(response.message || '获取课程失败', 'warning');
                DebugLog.warn('获取课程失败:', response.message);
            }
        } catch (error) {
            DebugLog.error('加载课程失败:', error);
            this.showStatus('加载失败: ' + error.message, 'error');
            this.showEmpty();
        } finally {
            AppState.isLoading = false;
            this.hideLoading();
        }
    }

    /**
     * 渲染课程列表
     */
    renderCourseList(courses) {
        DebugLog.info(`renderCourseList 被调用，课程数量: ${courses?.length || 0}`);

        if (!courses || courses.length === 0) {
            this.showEmpty();
            return;
        }

        const html = courses.map(course => `
            <div class="course-card" data-id="${course.id}">
                <div class="course-checkbox">
                    <input type="checkbox" class="course-check" data-id="${course.id}">
                </div>
                <div class="course-content">
                    <div class="course-header">
                        <h4 class="course-name">${Utils.escapeHtml(course.name)}</h4>
                        <span class="course-id">ID: ${course.id}</span>
                    </div>
                    <div class="course-meta">
                        ${course.teacher ? `<span class="meta-item">👨‍🏫 ${Utils.escapeHtml(course.teacher)}</span>` : ''}
                        ${course.semester ? `<span class="meta-item">📅 ${Utils.escapeHtml(course.semester)}</span>` : ''}
                    </div>
                </div>
                <div class="course-actions">
                    <button class="btn btn-sm btn-secondary btn-view" data-id="${course.id}" title="查看详情">
                        👁 查看
                    </button>
                    <button class="btn btn-sm btn-primary btn-download" data-id="${course.id}" title="下载资源">
                        ⬇ 下载
                    </button>
                </div>
            </div>
        `).join('');

        DebugLog.info('课程列表HTML已生成');
        this.elements.courseList.innerHTML = html;
        DebugLog.info('课程列表HTML已插入DOM');

        // 绑定课程卡片事件
        this.bindCourseCardEvents();
    }

    /**
     * 绑定课程卡片事件
     */
    bindCourseCardEvents() {
        DebugLog.info('绑定课程卡片事件...');

        // 复选框
        const checkboxes = this.elements.courseList.querySelectorAll('.course-check');
        DebugLog.info(`找到 ${checkboxes.length} 个复选框`);

        checkboxes.forEach(checkbox => {
            checkbox.addEventListener('change', (e) => {
                const courseId = e.target.dataset.id;
                if (e.target.checked) {
                    AppState.selectedCourses.add(courseId);
                } else {
                    AppState.selectedCourses.delete(courseId);
                }
                this.updateSelectionUI();
            });
        });

        // 查看按钮
        const viewButtons = this.elements.courseList.querySelectorAll('.btn-view');
        DebugLog.info(`找到 ${viewButtons.length} 个查看按钮`);

        viewButtons.forEach((btn, index) => {
            DebugLog.info(`绑定查看按钮[${index}]: courseId=${btn.dataset.id}`);
            btn.addEventListener('click', (e) => {
                DebugLog.info(`查看按钮被点击: courseId=${btn.dataset.id}`);
                e.preventDefault();
                e.stopPropagation();
                this.showCourseDetail(btn.dataset.id);
            });
        });

        // 下载按钮
        const downloadButtons = this.elements.courseList.querySelectorAll('.btn-download');
        DebugLog.info(`找到 ${downloadButtons.length} 个下载按钮`);

        downloadButtons.forEach((btn, index) => {
            DebugLog.info(`绑定下载按钮[${index}]: courseId=${btn.dataset.id}`);
            btn.addEventListener('click', (e) => {
                DebugLog.info(`下载按钮被点击: courseId=${btn.dataset.id}`);
                e.preventDefault();
                e.stopPropagation();
                this.downloadCourse(btn.dataset.id);
            });
        });

        DebugLog.success('课程卡片事件绑定完成');
    }

    /**
     * 更新选择UI
     */
    updateSelectionUI() {
        const count = AppState.selectedCourses.size;

        if (count > 0) {
            this.elements.batchActions.style.display = 'flex';
            this.elements.selectedCount.textContent = `已选择 ${count} 门课程`;
            this.elements.btnBatchDownload.disabled = false;
        } else {
            this.elements.batchActions.style.display = 'none';
            this.elements.btnBatchDownload.disabled = true;
        }

        // 更新全选状态
        const allChecked = AppState.courses.every(c => AppState.selectedCourses.has(c.id));
        this.elements.selectAll.checked = allChecked && AppState.courses.length > 0;
    }

    /**
     * 全选/取消全选
     */
    toggleSelectAll(checked) {
        if (checked) {
            AppState.courses.forEach(c => AppState.selectedCourses.add(c.id));
        } else {
            AppState.selectedCourses.clear();
        }

        // 更新复选框状态
        this.elements.courseList.querySelectorAll('.course-check').forEach(checkbox => {
            checkbox.checked = checked;
        });

        this.updateSelectionUI();
    }

    /**
     * 显示课程详情
     */
    async showCourseDetail(courseId) {
        const course = AppState.courses.find(c => String(c.id) === String(courseId));
        if (!course) {
            DebugLog.error(`未找到课程: ${courseId}`);
            return;
        }

        DebugLog.info(`显示课程详情: ${course.name} (ID: ${courseId})`);

        this.elements.modalCourseName.textContent = course.name;
        this.elements.modalCourseId.textContent = course.id;
        this.elements.modalTeacher.textContent = course.teacher || '未知';
        this.elements.modalCoursewareCount.textContent = '-';
        this.elements.modalVideoCount.textContent = '-';
        this.elements.modalResourceList.innerHTML = '<div class="loading-text">加载中...</div>';

        this.elements.courseModal.style.display = 'flex';

        // 获取课程资源
        try {
            DebugLog.info(`请求课程资源: courseId=${courseId}`);
            const response = await Utils.sendMessage('get_course_resources', { courseId });
            DebugLog.info(`课程资源响应:`, response);

            if (response.success && response.resources) {
                this.currentCourseDetail = {
                    courseId,
                    courseName: course.name,
                    ...response.resources
                };

                this.elements.modalCoursewareCount.textContent = response.resources.totalFiles || 0;
                this.elements.modalVideoCount.textContent = response.resources.totalVideos || 0;

                DebugLog.info(`课程资源: 课件=${response.resources.totalFiles}, 视频=${response.resources.totalVideos}`);
                DebugLog.info(`课件列表:`, response.resources.courseware);
                DebugLog.info(`视频列表:`, response.resources.videos);

                this.renderResourceList();
            } else {
                DebugLog.error('获取资源失败:', response);
                this.elements.modalResourceList.innerHTML = `<div class="empty-text">获取资源失败: ${response.error || '未知错误'}</div>`;
            }
        } catch (error) {
            DebugLog.error('获取课程资源失败:', error);
            this.elements.modalResourceList.innerHTML = `<div class="error-text">错误: ${error.message}</div>`;
        }
    }

    /**
     * 渲染资源列表
     */
    renderResourceList(type = 'all') {
        if (!this.currentCourseDetail) return;

        const { courseware, videos, courseName } = this.currentCourseDetail;
        let items = [];

        if (type === 'all' || type === 'courseware') {
            courseware.forEach(c => {
                (c.attachments || []).forEach((att, i) => {
                    items.push({
                        id: `cw-${c.id}-${i}`,
                        type: 'courseware',
                        title: att.name || `${c.title} - 附件${i + 1}`,
                        size: att.size,
                        url: att.url
                    });
                });
            });
        }

        if (type === 'all' || type === 'video') {
            videos.forEach(v => {
                items.push({
                    id: `v-${v.id}`,
                    type: 'video',
                    title: v.title,
                    duration: v.duration,
                    url: v.videoUrl
                });
            });
        }

        if (items.length === 0) {
            this.elements.modalResourceList.innerHTML = '<div class="empty-text">暂无资源</div>';
            return;
        }

        this.elements.modalResourceList.innerHTML = items.map(item => `
            <div class="resource-item" data-id="${item.id}">
                <label class="resource-checkbox">
                    <input type="checkbox" class="resource-check" data-id="${item.id}" checked>
                </label>
                <div class="resource-icon">${item.type === 'video' ? '🎬' : '📄'}</div>
                <div class="resource-info">
                    <div class="resource-title">${Utils.escapeHtml(item.title)}</div>
                    <div class="resource-meta">
                        ${item.size ? `📦 ${item.size}` : ''}
                        ${item.duration ? ` ⏱ ${Utils.formatDuration(item.duration)}` : ''}
                    </div>
                </div>
                <button class="btn btn-xs btn-secondary btn-download-resource" data-url="${item.url}" data-name="${item.title}">
                    ⬇
                </button>
            </div>
        `).join('');

        // 绑定资源下载事件
        this.elements.modalResourceList.querySelectorAll('.btn-download-resource').forEach(btn => {
            btn.addEventListener('click', async () => {
                const url = btn.dataset.url;
                const name = btn.dataset.name;
                if (url) {
                    await this.startDownload(url, name, courseName);
                }
            });
        });

        // 绑定资源选择事件
        this.elements.modalResourceList.querySelectorAll('.resource-check').forEach(checkbox => {
            checkbox.addEventListener('change', () => this.updateResourceSelection());
        });

        // 绑定资源类型筛选
        this.elements.courseModal.querySelectorAll('.resource-tab').forEach(tab => {
            tab.addEventListener('click', () => {
                this.elements.courseModal.querySelectorAll('.resource-tab').forEach(t => t.classList.remove('active'));
                tab.classList.add('active');
                this.renderResourceList(tab.dataset.type);
            });
        });

        this.updateResourceSelection();
    }

    /**
     * 更新资源选择状态
     */
    updateResourceSelection() {
        const checked = this.elements.modalResourceList.querySelectorAll('.resource-check:checked').length;
        this.elements.selectedResourceCount.textContent = checked;
        this.elements.modalDownloadSelected.disabled = checked === 0;
    }

    /**
     * 关闭模态框
     */
    closeModal() {
        this.elements.courseModal.style.display = 'none';
        this.currentCourseDetail = null;
    }

    /**
     * 下载课程资源
     */
    async downloadCourse(courseId) {
        const course = AppState.courses.find(c => String(c.id) === String(courseId));
        if (!course) return;

        this.showProgress('正在获取课程资源...', 0);

        try {
            const response = await Utils.sendMessage('get_course_resources', { courseId });

            if (response.success && response.resources) {
                const { courseware, videos, totalFiles, totalVideos } = response.resources;
                const total = totalFiles + totalVideos;

                if (total === 0) {
                    this.hideProgress();
                    alert('该课程暂无可下载资源');
                    return;
                }

                // 构建下载列表
                const downloadItems = [];

                courseware.forEach(c => {
                    (c.attachments || []).forEach(att => {
                        if (att.url) {
                            downloadItems.push({
                                url: att.url,
                                filename: att.name || '未命名文件',
                                courseName: course.name
                            });
                        }
                    });
                });

                videos.forEach(v => {
                    if (v.videoUrl) {
                        downloadItems.push({
                            url: v.videoUrl,
                            filename: `${v.title || '未命名视频'}.mp4`,
                            courseName: course.name
                        });
                    }
                });

                // 开始批量下载
                await this.startBatchDownload(downloadItems);
            }
        } catch (error) {
            this.hideProgress();
            alert('下载失败: ' + error.message);
        }
    }

    /**
     * 批量下载选中课程
     */
    async batchDownloadSelected() {
        const selectedIds = Array.from(AppState.selectedCourses);
        if (selectedIds.length === 0) return;

        this.showProgress('正在批量获取课程资源...', 0);

        try {
            // 批量获取资源
            const results = await Utils.sendMessage('batch_get_resources', { courseIds: selectedIds });

            const downloadItems = [];

            results.forEach((result, index) => {
                if (result.success && result.resources) {
                    const course = AppState.courses.find(c => c.id === result.courseId);
                    const courseName = course?.name || `课程${result.courseId}`;

                    // 添加课件
                    result.resources.courseware?.forEach(c => {
                        (c.attachments || []).forEach(att => {
                            if (att.url) {
                                downloadItems.push({
                                    url: att.url,
                                    filename: att.name || '未命名文件',
                                    courseName
                                });
                            }
                        });
                    });

                    // 添加视频
                    result.resources.videos?.forEach(v => {
                        if (v.videoUrl) {
                            downloadItems.push({
                                url: v.videoUrl,
                                filename: `${v.title || '未命名视频'}.mp4`,
                                courseName
                            });
                        }
                    });
                }
            });

            if (downloadItems.length === 0) {
                this.hideProgress();
                alert('选中课程暂无可下载资源');
                return;
            }

            await this.startBatchDownload(downloadItems);

        } catch (error) {
            this.hideProgress();
            alert('批量下载失败: ' + error.message);
        }
    }

    /**
     * 开始批量下载
     */
    async startBatchDownload(items) {
        const total = items.length;
        this.showProgress(`准备下载 ${total} 个文件...`, 0);

        try {
            await Utils.sendMessage('batch_download', { items });
            this.hideProgress();
            alert(`已添加 ${total} 个文件到下载队列`);
        } catch (error) {
            this.hideProgress();
            alert('下载失败: ' + error.message);
        }
    }

    /**
     * 下载全部资源
     */
    async downloadAllResources() {
        if (!this.currentCourseDetail) return;

        const { courseware, videos, courseName } = this.currentCourseDetail;
        const downloadItems = [];

        courseware.forEach(c => {
            (c.attachments || []).forEach(att => {
                if (att.url) {
                    downloadItems.push({
                        url: att.url,
                        filename: att.name || '未命名文件',
                        courseName
                    });
                }
            });
        });

        videos.forEach(v => {
            if (v.videoUrl) {
                downloadItems.push({
                    url: v.videoUrl,
                    filename: `${v.title || '未命名视频'}.mp4`,
                    courseName
                });
            }
        });

        if (downloadItems.length === 0) {
            alert('暂无可下载资源');
            return;
        }

        await this.startBatchDownload(downloadItems);
        this.closeModal();
    }

    /**
     * 下载选中资源
     */
    async downloadSelectedResources() {
        if (!this.currentCourseDetail) return;

        const checkedItems = this.elements.modalResourceList.querySelectorAll('.resource-check:checked');
        const downloadItems = [];
        const { courseName } = this.currentCourseDetail;

        checkedItems.forEach(checkbox => {
            const item = checkbox.closest('.resource-item');
            const url = item.querySelector('.btn-download-resource')?.dataset.url;
            const name = item.querySelector('.btn-download-resource')?.dataset.name;

            if (url) {
                downloadItems.push({
                    url,
                    filename: name || '未命名文件',
                    courseName
                });
            }
        });

        if (downloadItems.length === 0) return;

        await this.startBatchDownload(downloadItems);
        this.closeModal();
    }

    /**
     * 开始单个下载
     */
    async startDownload(url, filename, courseName) {
        try {
            await Utils.sendMessage('start_download', {
                url,
                filename,
                options: { courseName }
            });
        } catch (error) {
            alert('下载失败: ' + error.message);
        }
    }

    /**
     * 加载下载队列
     */
    async loadDownloads() {
        try {
            const response = await Utils.sendMessage('get_downloads');
            const { downloads, stats } = response || {};

            // 更新统计
            this.elements.statActive.textContent = stats?.activeCount || 0;
            this.elements.statCompleted.textContent = stats?.completedCount || 0;
            this.elements.statFailed.textContent = stats?.failedCount || 0;

            // 渲染下载列表
            if (downloads && downloads.length > 0) {
                this.elements.downloadList.innerHTML = downloads.map(item => `
                    <div class="download-item">
                        <div class="download-info">
                            <div class="download-name">${Utils.escapeHtml(item.originalFilename || item.filename)}</div>
                            <div class="download-status">
                                ${item.status === 'downloading' ? `${item.progress}%` : item.status}
                            </div>
                        </div>
                        ${item.status === 'downloading' ? `
                            <div class="progress-bar-mini">
                                <div class="progress-fill" style="width: ${item.progress}%"></div>
                            </div>
                        ` : ''}
                        <span class="status-badge ${item.status}">${this.getStatusText(item.status)}</span>
                    </div>
                `).join('');
            } else {
                this.elements.downloadList.innerHTML = `
                    <div class="empty-state">
                        <div class="empty-icon">📥</div>
                        <div class="empty-text">暂无下载任务</div>
                    </div>
                `;
            }
        } catch (error) {
            console.error('加载下载列表失败:', error);
        }
    }

    /**
     * 获取状态文本
     */
    getStatusText(status) {
        const texts = {
            pending: '等待中',
            downloading: '下载中',
            complete: '已完成',
            error: '失败',
            cancelled: '已取消'
        };
        return texts[status] || status;
    }

    /**
     * 筛选课程
     */
    filterCourses(keyword) {
        const filtered = AppState.courses.filter(c =>
            c.name.toLowerCase().includes(keyword.toLowerCase()) ||
            (c.teacher && c.teacher.toLowerCase().includes(keyword.toLowerCase()))
        );
        this.renderCourseList(filtered);
    }

    /**
     * 按类型筛选
     */
    filterCoursesByType(type) {
        // TODO: 实现类型筛选
        this.renderCourseList(AppState.courses);
    }

    /**
     * 显示加载状态
     */
    showLoading(text) {
        this.elements.loadingText.textContent = text;
        this.elements.loadingOverlay.style.display = 'flex';
    }

    /**
     * 隐藏加载状态
     */
    hideLoading() {
        this.elements.loadingOverlay.style.display = 'none';
    }

    /**
     * 显示空状态
     */
    showEmpty() {
        this.elements.emptyState.style.display = 'flex';
        this.elements.courseList.innerHTML = '';
    }

    /**
     * 隐藏空状态
     */
    hideEmpty() {
        this.elements.emptyState.style.display = 'none';
    }

    /**
     * 显示状态消息
     */
    showStatus(message, type = 'info') {
        this.elements.statusMessage.textContent = message;
        this.elements.statusBar.className = `status-bar ${type}`;
    }

    /**
     * 显示进度
     */
    showProgress(title, percent) {
        this.elements.progressTitle.textContent = title;
        this.elements.progressPercent.textContent = `${percent}%`;
        this.elements.progressFill.style.width = `${percent}%`;
        this.elements.progressToast.style.display = 'block';
    }

    /**
     * 更新进度
     */
    updateProgress(percent) {
        this.elements.progressPercent.textContent = `${percent}%`;
        this.elements.progressFill.style.width = `${percent}%`;
    }

    /**
     * 隐藏进度
     */
    hideProgress() {
        this.elements.progressToast.style.display = 'none';
    }
}

// ============================================
// 消息监听
// ============================================

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    const { type, data } = message;

    switch (type) {
        case 'batch_progress':
        case 'batch_download_progress':
            if (window.appUI && data) {
                window.appUI.showProgress(`正在处理 (${data.current}/${data.total})...`, data.progress);
            }
            break;

        case 'download_started':
        case 'download_complete':
        case 'download_error':
        case 'download_progress':
            // 更新下载列表
            if (window.appUI && AppState.currentTab === 'downloads') {
                window.appUI.loadDownloads();
            }
            break;
    }

    sendResponse({ received: true });
    return true;
});

// ============================================
// 初始化
// ============================================

document.addEventListener('DOMContentLoaded', async () => {
    window.appUI = new UIManager();
    await window.appUI.init();
});