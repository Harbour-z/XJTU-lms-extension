/**
 * ============================================================
 * Claude Code XJTU LMS Extension - API Module
 * ============================================================
 * LMS系统API接口模块，负责：
 * 1. 获取用户课程列表
 * 2. 获取课程直播活动列表
 * 3. 获取视频下载链接
 * 4. 处理网络请求和错误
 *
 * 视频URL解析规则：
 * - 可下载URL必须同时满足：
 *   a) URL路径以.mp4结尾
 *   b) 查询参数中同时存在response-content-disposition=attachment与X-Amz-Signature
 * - 预览/元数据URL（如rms-v5.xjtu.edu.cn的preview链接）直接丢弃
 * ============================================================
 */

// ============================================
// 调试日志工具
// ============================================

const ApiDebugLog = {
    PREFIX: '[XJTU-LMS-API]',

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

const LmsApi = {
    // API基础URL
    BASE_URL: 'https://lms.xjtu.edu.cn',

    // 请求配置
    CONFIG: {
        TIMEOUT: 30000,
        RETRY_COUNT: 3,
        RETRY_DELAY: 1000,
        // 视频探活配置
        VIDEO_PROBE_TIMEOUT: 10000,
        VIDEO_PROBE_MAX_RETRIES: 2
    },

    /**
     * 通用请求方法
     */
    async request(url, options = {}) {
        ApiDebugLog.info(`发起请求: ${url.substring(0, 100)}...`);
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), options.timeout || this.CONFIG.TIMEOUT);

        try {
            const response = await fetch(url, {
                ...options,
                signal: controller.signal,
                credentials: 'include',  // 携带Cookie
                headers: {
                    'Accept': 'application/json, text/html, */*',
                    'X-Requested-With': 'XMLHttpRequest',
                    ...options.headers
                }
            });

            clearTimeout(timeoutId);

            ApiDebugLog.success(`请求成功: HTTP ${response.status}`);

            if (!response.ok) {
                throw new Error(`HTTP ${response.status}: ${response.statusText}`);
            }

            const contentType = response.headers.get('content-type');
            if (contentType?.includes('application/json')) {
                const json = await response.json();
                ApiDebugLog.info('响应类型: JSON', json);
                return json;
            } else if (contentType?.includes('text/html')) {
                const html = await response.text();
                ApiDebugLog.info(`响应类型: HTML, 长度=${html.length}`);
                return html;
            }
            const text = await response.text();
            ApiDebugLog.info(`响应类型: Text, 长度=${text.length}`);
            return text;

        } catch (error) {
            clearTimeout(timeoutId);
            if (error.name === 'AbortError') {
                ApiDebugLog.error('请求超时');
                throw new Error('请求超时');
            }
            ApiDebugLog.error(`请求失败: ${error.message}`);
            throw error;
        }
    },

    /**
     * 获取用户课程列表
     * API: https://lms.xjtu.edu.cn/api/my-courses
     */
    async getUserCourses() {
        ApiDebugLog.info('开始获取用户课程列表...');
        try {
            const url = `${this.BASE_URL}/api/my-courses`;
            const response = await this.request(url);

            ApiDebugLog.info('课程API响应:', response);

            if (response && response.courses) {
                const courses = this.parseCourseList(response.courses);
                ApiDebugLog.success(`解析到 ${courses.length} 门课程`);
                return courses;
            }

            ApiDebugLog.warn('响应中没有课程数据');
            return [];

        } catch (error) {
            ApiDebugLog.error('获取课程列表失败:', error.message);
            throw new Error('获取课程列表失败，请确保已登录LMS系统');
        }
    },

    /**
     * 解析课程列表数据
     */
    parseCourseList(courses) {
        return courses.map(course => ({
            id: course.id,
            name: course.name || course.display_name,
            code: course.course_code,
            // 提取所有教师姓名
            teachers: (course.instructors || []).map(i => i.name).join(', '),
            department: course.department?.name || '',
            credit: course.credit,
            // 课程状态
            isStarted: course.is_started,
            isClosed: course.is_closed,
            // 学期信息
            semesterId: course.semester_id,
            startDate: course.start_date,
            endDate: course.end_date
        }));
    },

    /**
     * 获取课程的直播活动列表
     * API: /api/courses/{courseId}/live-activities
     */
    async getCourseLiveActivities(courseId, page = 1, pageSize = 50) {
        ApiDebugLog.info(`获取课程 ${courseId} 的直播活动...`);
        try {
            // 构建请求URL - 使用append添加多个types[]参数
            const params = new URLSearchParams();
            params.append('status', '');
            params.append('types[]', 'lecture_live');
            params.append('types[]', 'chatroom');
            params.append('types[]', 'third_party_live');
            params.append('page', page.toString());
            params.append('page_size', pageSize.toString());

            const url = `${this.BASE_URL}/api/courses/${courseId}/live-activities?${params}`;
            const response = await this.request(url);

            // API返回的是items字段，兼容处理
            const activityList = response?.items || response?.activities || [];
            if (activityList.length > 0) {
                const activities = this.parseActivityList(activityList, courseId);
                ApiDebugLog.success(`课程 ${courseId} 有 ${activities.length} 个直播活动`);
                return {
                    activities,
                    total: response.total || activityList.length,
                    page: page,
                    pageSize: pageSize
                };
            }

            ApiDebugLog.warn(`课程 ${courseId} 没有直播活动`);
            return { activities: [], total: 0, page, pageSize };

        } catch (error) {
            ApiDebugLog.error(`获取课程${courseId}直播活动失败:`, error.message);
            return { activities: [], total: 0, page, pageSize };
        }
    },

    /**
     * 解析直播活动列表
     */
    parseActivityList(activities, courseId) {
        return activities.map(activity => ({
            id: activity.id,
            courseId: courseId,
            title: activity.title || activity.name || '未命名活动',
            // 活动类型
            type: activity.type,
            // 时间信息
            startTime: activity.start_time,
            endTime: activity.end_time,
            // 状态: created, started, ended
            status: activity.status,
            // 是否有录播
            hasRecording: activity.has_recording || activity.status === 'ended',
            // 录播视频URL（如果有）
            videoUrl: activity.video_url || activity.recording_url || null
        }));
    },

    /**
     * 获取课程的所有资源（课件和视频）
     * 这是background.js调用的主要方法
     */
    async getCourseResources(courseId) {
        ApiDebugLog.info(`========== 获取课程 ${courseId} 的所有资源 ==========`);

        const result = {
            courseware: [],
            videos: [],
            totalFiles: 0,
            totalVideos: 0
        };

        try {
            // 1. 获取课件资源
            ApiDebugLog.info(`步骤1: 获取课程 ${courseId} 的课件列表...`);
            const coursewareUrl = `${this.BASE_URL}/api/courses/${courseId}/courseware`;
            try {
                const coursewareResponse = await this.request(coursewareUrl);
                ApiDebugLog.info(`课件API响应:`, coursewareResponse);
                if (coursewareResponse && coursewareResponse.items) {
                    result.courseware = this.parseCoursewareItems(coursewareResponse.items);
                    result.totalFiles = result.courseware.reduce((sum, c) => sum + (c.attachments?.length || 0), 0);
                    ApiDebugLog.success(`找到 ${result.courseware.length} 个课件项目, ${result.totalFiles} 个附件`);
                }
            } catch (e) {
                ApiDebugLog.warn(`获取课件列表失败: ${e.message}`);
            }

            // 2. 获取直播活动（视频）
            ApiDebugLog.info(`步骤2: 获取课程 ${courseId} 的直播活动...`);
            const liveResponse = await this.getCourseLiveActivities(courseId);
            ApiDebugLog.info(`直播活动响应:`, liveResponse);

            if (liveResponse && liveResponse.activities && liveResponse.activities.length > 0) {
                ApiDebugLog.info(`共找到 ${liveResponse.activities.length} 个直播活动`);

                const activityIds = liveResponse.activities.map(a => a.id);
                const activityMap = new Map(liveResponse.activities.map(a => [a.id, a]));

                const batchResults = await this.batchGetLiveActivityVideos(
                    courseId,
                    activityIds,
                    3,
                    (progress) => {
                        ApiDebugLog.info(`进度: ${progress.current}/${progress.total} - 活动 ${progress.activityId} 找到 ${progress.found} 个视频`);
                    }
                );

                for (const [activityId, videos] of Object.entries(batchResults)) {
                    const activity = activityMap.get(activityId);
                    if (videos && videos.length > 0) {
                        ApiDebugLog.success(`活动 ${activity?.title || activityId} 找到 ${videos.length} 个视频`);
                        result.videos.push(...videos.map(v => ({
                            id: activityId,
                            title: v.title || activity?.title || '录播视频',
                            videoUrl: v.url,
                            duration: v.duration || 0
                        })));
                    }
                }

                result.totalVideos = result.videos.length;
                ApiDebugLog.success(`总计找到 ${result.totalVideos} 个视频`);
            }

            ApiDebugLog.success(`========== 课程 ${courseId} 资源获取完成: 课件=${result.totalFiles}, 视频=${result.totalVideos} ==========`);
            return result;

        } catch (error) {
            ApiDebugLog.error(`获取课程 ${courseId} 资源失败:`, error.message);
            return result;
        }
    },

    /**
     * 解析课件项目
     */
    parseCoursewareItems(items) {
        return items.map(item => ({
            id: item.id,
            title: item.title || item.name || '未命名课件',
            attachments: (item.attachments || []).map(att => ({
                id: att.id || att.upload_id,
                name: att.name || att.filename || '未命名文件',
                size: att.size ? this.formatSize(att.size) : null,
                url: att.url || null
            }))
        }));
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
        return `${bytes.toFixed(1)} ${units[i]}`;
    },

    /**
     * 从直播活动详情页获取视频下载链接
     * 
     * 工作流程：
     * 1. 打开 tab 加载直播活动详情页面
     * 2. 注入脚本从页面中提取视频 URL
     * 3. 跟随 preview URL 的重定向获取真正的视频资源
     */
    async getLiveActivityVideos(courseId, activityId) {
        ApiDebugLog.info(`获取直播活动 ${activityId} 的视频...`);

        const pageUrl = `${this.BASE_URL}/course/${courseId}/live-activities#/${activityId}/detail`;
        ApiDebugLog.info(`页面URL: ${pageUrl}`);

        return new Promise((resolve) => {
            let resolved = false;
            let tabId = null;

            const cleanup = () => {
                if (tabId) {
                    chrome.tabs.remove(tabId).catch(() => {});
                }
            };

            const finishWithResults = async (videoUrls, currentTabId = null) => {
                if (resolved) return;
                resolved = true;

                ApiDebugLog.info(`从页面提取到 ${videoUrls.length} 个URL`);

                const videos = [];
                for (const item of videoUrls) {
                    const url = item.url;
                    ApiDebugLog.info(`处理URL: ${url.substring(0, 100)}...`);

                    if (url.includes('.mp4') && !url.includes('preview')) {
                        videos.push({
                            title: '录播视频',
                            url: url,
                            previewUrl: url,
                            duration: 0,
                            type: 'video'
                        });
                        ApiDebugLog.success(`找到视频URL: ${url.substring(0, 80)}...`);
                    } else if (url.includes('rms-v5.xjtu.edu.cn') && (url.includes('/videos/') || url.includes('preview'))) {
                        const resolvedUrl = await this.resolveRedirectUrl(url, currentTabId);
                        if (resolvedUrl && (resolvedUrl.includes('.mp4') || resolvedUrl.includes('X-Amz-Signature'))) {
                            videos.push({
                                title: '录播视频',
                                url: resolvedUrl,
                                previewUrl: url,
                                duration: 0,
                                type: 'video'
                            });
                            ApiDebugLog.success(`解析重定向后找到视频: ${resolvedUrl.substring(0, 80)}...`);
                        }
                    }
                }

                cleanup();

                if (videos.length > 0) {
                    ApiDebugLog.success(`共找到 ${videos.length} 个视频`);
                } else {
                    ApiDebugLog.warn(`未找到视频资源`);
                }

                resolve(videos);
            };

            const extractVideoUrls = () => {
                const urls = [];
                const scripts = document.querySelectorAll('script');
                
                scripts.forEach((script) => {
                    const content = script.textContent;
                    if (!content) return;

                    const mp4Matches = content.match(/https?:\/\/[^\s"'<>]+\.mp4[^\s"'<>]*/g);
                    if (mp4Matches) {
                        mp4Matches.forEach(url => {
                            if (!urls.find(u => u.url === url)) {
                                urls.push({ url, source: 'script-mp4' });
                            }
                        });
                    }

                    const rmsMatches = content.match(/https?:\/\/rms-v5\.xjtu\.edu\.cn[^\s"'<>]*\/videos\/[^\s"'<>]*/g);
                    if (rmsMatches) {
                        rmsMatches.forEach(url => {
                            if (!urls.find(u => u.url === url)) {
                                urls.push({ url, source: 'script-rms' });
                            }
                        });
                    }

                    const previewMatches = content.match(/https?:\/\/rms-v5\.xjtu\.edu\.cn[^\s"'<>]*preview[^\s"'<>]*/gi);
                    if (previewMatches) {
                        previewMatches.forEach(url => {
                            if (!urls.find(u => u.url === url)) {
                                urls.push({ url, source: 'script-preview' });
                            }
                        });
                    }
                });

                const videoElements = document.querySelectorAll('video');
                videoElements.forEach((video) => {
                    let src = video.src || video.currentSrc;
                    if (!src) {
                        const source = video.querySelector('source');
                        src = source?.src;
                    }
                    if (src && !urls.find(u => u.url === src)) {
                        urls.push({ url: src, source: 'video-element' });
                    }
                });

                return urls;
            };

            chrome.tabs.create({ url: pageUrl, active: false }, (tab) => {
                tabId = tab.id;
                ApiDebugLog.info(`已打开后台tab: ${tabId}`);

                const maxWait = 30000;

                chrome.tabs.onUpdated.addListener(function listener(updatedTabId, changeInfo) {
                    if (updatedTabId === tabId && changeInfo.status === 'complete') {
                        chrome.tabs.onUpdated.removeListener(listener);
                        ApiDebugLog.info(`页面加载完成，注入脚本提取URL...`);

                        setTimeout(() => {
                            chrome.scripting.executeScript({
                                target: { tabId: tabId },
                                func: extractVideoUrls
                            }).then((results) => {
                                if (results && results[0] && results[0].result) {
                                    finishWithResults(results[0].result, tabId);
                                } else {
                                    ApiDebugLog.warn(`脚本执行无结果`);
                                    finishWithResults([], tabId);
                                }
                            }).catch((err) => {
                                ApiDebugLog.error(`脚本注入失败: ${err.message}`);
                                finishWithResults([], tabId);
                            });
                        }, 2000);
                    }
                });

                setTimeout(() => {
                    if (!resolved) {
                        ApiDebugLog.warn(`等待超时`);
                        finishWithResults([], tabId);
                    }
                }, maxWait);
            });
        });
    },

    /**
     * 批量并行获取多个直播活动的视频
     * @param {string} courseId 课程ID
     * @param {Array<string>} activityIds 活动ID数组
     * @param {number} concurrency 并发数（默认3）
     * @param {Function} onProgress 进度回调
     */
    async batchGetLiveActivityVideos(courseId, activityIds, concurrency = 3, onProgress = null) {
        ApiDebugLog.info(`批量获取 ${activityIds.length} 个直播活动的视频，并发数: ${concurrency}`);

        const results = new Map();
        let completed = 0;

        const extractVideoUrls = () => {
            const urls = [];
            const scripts = document.querySelectorAll('script');
            
            scripts.forEach((script) => {
                const content = script.textContent;
                if (!content) return;

                const mp4Matches = content.match(/https?:\/\/[^\s"'<>]+\.mp4[^\s"'<>]*/g);
                if (mp4Matches) {
                    mp4Matches.forEach(url => {
                        if (!urls.find(u => u.url === url)) {
                            urls.push({ url, source: 'script-mp4' });
                        }
                    });
                }

                const rmsMatches = content.match(/https?:\/\/rms-v5\.xjtu\.edu\.cn[^\s"'<>]*\/videos\/[^\s"'<>]*/g);
                if (rmsMatches) {
                    rmsMatches.forEach(url => {
                        if (!urls.find(u => u.url === url)) {
                            urls.push({ url, source: 'script-rms' });
                        }
                    });
                }

                const previewMatches = content.match(/https?:\/\/rms-v5\.xjtu\.edu\.cn[^\s"'<>]*preview[^\s"'<>]*/gi);
                if (previewMatches) {
                    previewMatches.forEach(url => {
                        if (!urls.find(u => u.url === url)) {
                            urls.push({ url, source: 'script-preview' });
                        }
                    });
                }
            });

            const videoElements = document.querySelectorAll('video');
            videoElements.forEach((video) => {
                let src = video.src || video.currentSrc;
                if (!src) {
                    const source = video.querySelector('source');
                    src = source?.src;
                }
                if (src && !urls.find(u => u.url === src)) {
                    urls.push({ url: src, source: 'video-element' });
                }
            });

            return urls;
        };

        const processActivity = (activityId) => {
            return new Promise((resolve) => {
                const pageUrl = `${this.BASE_URL}/course/${courseId}/live-activities#/${activityId}/detail`;
                let tabId = null;
                let resolved = false;

                const cleanup = () => {
                    if (tabId) {
                        chrome.tabs.remove(tabId).catch(() => {});
                    }
                };

                const finish = async (videoUrls, currentTabId = null) => {
                    if (resolved) return;
                    resolved = true;

                    const videos = [];
                    for (const item of videoUrls) {
                        const url = item.url;
                        if (url.includes('.mp4') && !url.includes('preview')) {
                            videos.push({
                                title: '录播视频',
                                url: url,
                                previewUrl: url,
                                duration: 0,
                                type: 'video'
                            });
                        } else if (url.includes('rms-v5.xjtu.edu.cn') && (url.includes('/videos/') || url.includes('preview'))) {
                            const resolvedUrl = await this.resolveRedirectUrl(url, currentTabId);
                            if (resolvedUrl && (resolvedUrl.includes('.mp4') || resolvedUrl.includes('X-Amz-Signature'))) {
                                videos.push({
                                    title: '录播视频',
                                    url: resolvedUrl,
                                    previewUrl: url,
                                    duration: 0,
                                    type: 'video'
                                });
                            }
                        }
                    }

                    cleanup();

                    results.set(activityId, videos);
                    completed++;

                    if (onProgress) {
                        onProgress({
                            current: completed,
                            total: activityIds.length,
                            activityId,
                            found: videos.length
                        });
                    }

                    resolve();
                };

                chrome.tabs.create({ url: pageUrl, active: false }, (tab) => {
                    tabId = tab.id;

                    const maxWait = 20000;

                    chrome.tabs.onUpdated.addListener(function listener(updatedTabId, changeInfo) {
                        if (updatedTabId === tabId && changeInfo.status === 'complete') {
                            chrome.tabs.onUpdated.removeListener(listener);

                            setTimeout(() => {
                                chrome.scripting.executeScript({
                                    target: { tabId: tabId },
                                    func: extractVideoUrls
                                }).then((results) => {
                                    if (results && results[0] && results[0].result) {
                                        finish(results[0].result, tabId);
                                    } else {
                                        finish([], tabId);
                                    }
                                }).catch(() => {
                                    finish([], tabId);
                                });
                            }, 2000);
                        }
                    });

                    setTimeout(() => {
                        if (!resolved) {
                            finish([], tabId);
                        }
                    }, maxWait);
                });
            });
        };

        const batches = [];
        for (let i = 0; i < activityIds.length; i += concurrency) {
            batches.push(activityIds.slice(i, i + concurrency));
        }

        for (const batch of batches) {
            await Promise.all(batch.map(activityId => processActivity(activityId)));
        }

        const finalResults = {};
        for (const [activityId, videos] of results) {
            finalResults[activityId] = videos;
        }

        ApiDebugLog.success(`批量获取完成，共处理 ${completed} 个活动`);
        return finalResults;
    },

    /**
     * 解析重定向URL获取真实的下载链接
     * 对于 preview URL，跟随重定向获取真正的视频资源
     * 使用 tab 中的 XHR 来绕过 CORS 限制
     */
    async resolveRedirectUrl(url, tabId = null) {
        ApiDebugLog.info(`解析重定向URL: ${url.substring(0, 100)}...`);

        if (url.includes('X-Amz-Signature') || url.includes('response-content-disposition=attachment')) {
            ApiDebugLog.success(`URL已包含签名参数，直接返回`);
            return url;
        }

        const resolveWithXHR = async (targetTabId) => {
            try {
                const results = await chrome.scripting.executeScript({
                    target: { tabId: targetTabId },
                    func: (requestUrl) => {
                        return new Promise((resolve) => {
                            const xhr = new XMLHttpRequest();
                            xhr.open('HEAD', requestUrl, true);
                            xhr.timeout = 15000;
                            xhr.onload = function() {
                                resolve({ success: true, responseURL: xhr.responseURL, status: xhr.status });
                            };
                            xhr.onerror = function() {
                                resolve({ success: false, error: 'XHR请求失败' });
                            };
                            xhr.ontimeout = function() {
                                resolve({ success: false, error: 'XHR请求超时' });
                            };
                            xhr.send();
                        });
                    },
                    args: [url]
                });

                if (results && results[0] && results[0].result) {
                    const result = results[0].result;
                    if (result.success && result.responseURL && result.responseURL !== url) {
                        ApiDebugLog.success(`XHR重定向到: ${result.responseURL.substring(0, 100)}...`);
                        return result.responseURL;
                    } else if (!result.success) {
                        ApiDebugLog.warn(`XHR失败: ${result.error}`);
                    }
                }
            } catch (e) {
                ApiDebugLog.warn(`XHR执行失败: ${e.message}`);
            }
            return null;
        };

        if (tabId) {
            const resolved = await resolveWithXHR(tabId);
            if (resolved) return resolved;
        }

        try {
            const tabs = await chrome.tabs.query({ url: 'https://lms.xjtu.edu.cn/*' });
            if (tabs.length > 0) {
                for (const tab of tabs) {
                    const resolved = await resolveWithXHR(tab.id);
                    if (resolved) return resolved;
                }
            }
        } catch (e) {
            ApiDebugLog.warn(`查找LMS标签页失败: ${e.message}`);
        }

        try {
            const tempTab = await chrome.tabs.create({
                url: 'about:blank',
                active: false
            });

            await new Promise(resolve => setTimeout(resolve, 100));

            const resolved = await resolveWithXHR(tempTab.id);

            await chrome.tabs.remove(tempTab.id).catch(() => {});

            if (resolved) return resolved;
        } catch (e) {
            ApiDebugLog.warn(`临时标签页方案失败: ${e.message}`);
        }

        ApiDebugLog.warn(`所有重定向解析方案失败，返回原始URL`);
        return url;
    },

    /**
     * 批量获取多门课程的直播活动
     */
    async batchGetLiveActivities(courseIds, onProgress) {
        const results = [];
        const total = courseIds.length;

        for (let i = 0; i < courseIds.length; i++) {
            const courseId = courseIds[i];

            try {
                const response = await this.getCourseLiveActivities(courseId);
                results.push({
                    courseId,
                    success: true,
                    activities: response.activities,
                    total: response.total
                });
            } catch (error) {
                results.push({
                    courseId,
                    success: false,
                    error: error.message,
                    activities: []
                });
            }

            // 进度回调
            if (onProgress) {
                onProgress({
                    current: i + 1,
                    total,
                    courseId,
                    progress: Math.round(((i + 1) / total) * 100)
                });
            }

            // 延迟避免请求过快
            if (i < courseIds.length - 1) {
                await new Promise(resolve => setTimeout(resolve, 200));
            }
        }

        return results;
    },

    /**
     * 获取文件下载链接
     */
    async getDownloadUrl(uploadId) {
        return new Promise((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            xhr.open('HEAD', `${this.BASE_URL}/api/uploads/${uploadId}/blob`, true);
            xhr.timeout = this.CONFIG.TIMEOUT;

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

    /**
     * 检查用户登录状态
     */
    async checkLoginStatus() {
        try {
            const url = `${this.BASE_URL}/api/my-courses`;
            const response = await this.request(url);
            return !!response && !!response.courses;
        } catch {
            return false;
        }
    },

    // ============================================================
    // 视频URL分类与验证模块
    // ============================================================

    /**
     * 判断URL是否为可下载视频链接
     * 规则：
     * 1. URL路径以.mp4结尾
     * 2. 查询参数中同时存在 response-content-disposition=attachment 和 X-Amz-Signature
     * 注意：response-content-disposition 的值可能是 "attachment; filename*=..."
     *       或URL编码后的 "attachment%3B%20filename%2A%3D..."
     * @param {string} url - 待检测的URL
     * @returns {boolean} - 是否为可下载链接
     */
    isDownloadableVideoUrl(url) {
        if (!url || typeof url !== 'string') return false;

        try {
            const urlObj = new URL(url);

            // 检查路径是否以.mp4结尾
            const path = urlObj.pathname;
            if (!path.toLowerCase().endsWith('.mp4')) {
                return false;
            }

            // 检查查询参数
            const params = urlObj.searchParams;

            // 检查是否存在 X-Amz-Signature
            const hasSignature = params.has('X-Amz-Signature') ||
                                 params.has('X-Amz-Signature'.toLowerCase());

            // 检查 response-content-disposition 是否包含 attachment
            // 注意：值可能是 "attachment; filename*=..." 或URL编码的
            const disposition = params.get('response-content-disposition') || '';
            const decodedDisposition = decodeURIComponent(disposition);
            const hasAttachment = decodedDisposition.includes('attachment');

            // 必须同时满足两个条件
            return hasSignature && hasAttachment;

        } catch (error) {
            // URL解析失败，不是有效URL
            return false;
        }
    },

    /**
     * 判断URL是否为预览/元数据链接（不可下载）
     * 特征：
     * - 域名为 rms-v5.xjtu.edu.cn
     * - 包含 /preview? 或 previewToken=
     * @param {string} url - 待检测的URL
     * @returns {boolean} - 是否为预览链接
     */
    isPreviewUrl(url) {
        if (!url || typeof url !== 'string') return false;

        const lowerUrl = url.toLowerCase();

        // 预览链接特征
        const previewPatterns = [
            '/preview?',
            'previewtoken=',
            'rms-v5.xjtu.edu.cn'
        ];

        return previewPatterns.some(pattern => lowerUrl.includes(pattern));
    },

    /**
     * 从URL中提取文件名
     * @param {string} url - 视频URL
     * @returns {string} - 文件名
     */
    extractFilename(url) {
        try {
            const urlObj = new URL(url);

            // 优先从 response-content-disposition 提取
            const disposition = urlObj.searchParams.get('response-content-disposition') || '';
            const filenameMatch = disposition.match(/filename\*?=UTF-8''([^;]+)/i) ||
                                   disposition.match(/filename="?([^";]+)"?/i);
            if (filenameMatch) {
                return decodeURIComponent(filenameMatch[1]);
            }

            // 从路径提取
            const pathParts = urlObj.pathname.split('/');
            const filename = pathParts[pathParts.length - 1];
            return filename || 'video.mp4';

        } catch {
            return 'video.mp4';
        }
    },

    /**
     * 对候选URL列表进行分类
     * @param {string[]} urls - 候选URL数组
     * @returns {{downloadable: Array, preview: Array}} - 分类结果
     */
    classifyVideoUrls(urls) {
        ApiDebugLog.info(`开始分类 ${urls.length} 个候选URL...`);

        const result = {
            downloadable: [],  // 可下载链接
            preview: []         // 预览链接
        };

        const seen = new Set();  // 去重

        for (const url of urls) {
            // 去重
            if (seen.has(url)) continue;
            seen.add(url);

            // 提取文件名
            const filename = this.extractFilename(url);

            // 检查attachment参数（需要解码）
            let hasAttachment = false;
            let hasSignature = false;
            try {
                const urlObj = new URL(url);
                const disposition = urlObj.searchParams.get('response-content-disposition') || '';
                hasAttachment = decodeURIComponent(disposition).includes('attachment');
                hasSignature = urlObj.searchParams.has('X-Amz-Signature') ||
                              urlObj.searchParams.has('x-amz-signature');
            } catch {
                // URL解析失败，使用简单匹配
                hasAttachment = url.includes('response-content-disposition=attachment') ||
                               url.includes('response-content-disposition%3Dattachment');
                hasSignature = url.includes('X-Amz-Signature=') ||
                             url.includes('X-Amz-Signature%3D') ||
                             url.toLowerCase().includes('x-amz-signature=');
            }

            const urlInfo = {
                url: url,
                filename: filename,
                urlLength: url.length,
                hasAttachment: hasAttachment,
                hasSignature: hasSignature
            };

            // 首先判断是否为预览链接
            if (this.isPreviewUrl(url)) {
                result.preview.push(urlInfo);
                ApiDebugLog.warn(`[预览链接-丢弃] ${filename}: ${url.substring(0, 100)}...`);
                continue;
            }

            // 判断是否为可下载链接
            if (this.isDownloadableVideoUrl(url)) {
                result.downloadable.push(urlInfo);
                ApiDebugLog.success(`[可下载] ${filename}: attachment=${hasAttachment}, signature=${hasSignature}`);
            } else {
                // 其他链接放入预览列表（可能需要进一步处理）
                result.preview.push(urlInfo);
                ApiDebugLog.info(`[非标准下载链接] ${filename}: attachment=${hasAttachment}, signature=${hasSignature}`);
            }
        }

        ApiDebugLog.info(`URL分类完成: 可下载=${result.downloadable.length}, 预览/其他=${result.preview.length}`);

        return result;
    },

    /**
     * 兜底策略：从候选URL中选择最佳下载地址
     * 当标准分类后无可下载链接时使用
     * @param {Array} candidates - 候选URL信息数组
     * @returns {Array} - 选中的下载地址（最多1个）
     */
    fallbackSelectBestUrl(candidates) {
        if (!candidates || candidates.length === 0) return [];

        ApiDebugLog.warn('触发兜底策略，从候选中选择最佳下载地址...');

        // 优先选择含attachment的
        const withAttachment = candidates.filter(u => u.hasAttachment);
        if (withAttachment.length > 0) {
            // 如果有多个，选择URL最长的（通常意味着有更多签名参数）
            withAttachment.sort((a, b) => b.urlLength - a.urlLength);
            ApiDebugLog.success(`[兜底] 选择含attachment的最长URL: ${withAttachment[0].filename}`);
            return [withAttachment[0]];
        }

        // 其次选择含签名的
        const withSignature = candidates.filter(u => u.hasSignature);
        if (withSignature.length > 0) {
            withSignature.sort((a, b) => b.urlLength - a.urlLength);
            ApiDebugLog.success(`[兜底] 选择含签名的最长URL: ${withSignature[0].filename}`);
            return [withSignature[0]];
        }

        // 最后选择URL最长的
        candidates.sort((a, b) => b.urlLength - a.urlLength);
        ApiDebugLog.info(`[兜底] 选择最长URL: ${candidates[0].filename}`);
        return [candidates[0]];
    },

    /**
     * 探活验证视频URL是否可访问
     * @param {string} url - 视频URL
     * @returns {Promise<{valid: boolean, status: number, contentType: string, error?: string}>}
     */
    async probeVideoUrl(url) {
        const startTime = Date.now();

        try {
            ApiDebugLog.info(`开始探活: ${url.substring(0, 80)}...`);

            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), this.CONFIG.VIDEO_PROBE_TIMEOUT);

            const response = await fetch(url, {
                method: 'HEAD',
                signal: controller.signal,
                mode: 'cors'
            });

            clearTimeout(timeoutId);
            const elapsed = Date.now() - startTime;

            const contentType = response.headers.get('content-type') || '';
            const contentLength = response.headers.get('content-length') || '0';

            const result = {
                valid: response.ok && contentType.includes('video/'),
                status: response.status,
                contentType: contentType,
                contentLength: parseInt(contentLength, 10),
                elapsed: elapsed,
                url: url
            };

            if (result.valid) {
                ApiDebugLog.success(`探活成功: 状态=${response.status}, 耗时=${elapsed}ms, 大小=${contentLength}bytes`);
            } else {
                ApiDebugLog.warn(`探活失败: 状态=${response.status}, 类型=${contentType}`);
            }

            return result;

        } catch (error) {
            const elapsed = Date.now() - startTime;
            const errorMsg = error.name === 'AbortError' ? '超时' : error.message;

            ApiDebugLog.error(`探活失败: ${errorMsg}, 耗时=${elapsed}ms`);

            return {
                valid: false,
                status: 0,
                contentType: '',
                contentLength: 0,
                elapsed: elapsed,
                error: errorMsg,
                url: url
            };
        }
    },

    /**
     * 批量探活验证URL，返回第一个有效的
     * @param {Array} urlInfos - URL信息数组
     * @returns {Promise<{urlInfo: object|null, probeResult: object}>}
     */
    async probeAndSelectBestUrl(urlInfos) {
        if (!urlInfos || urlInfos.length === 0) {
            ApiDebugLog.warn('没有候选URL需要探活');
            return { urlInfo: null, probeResult: null };
        }

        ApiDebugLog.info(`开始对 ${urlInfos.length} 个URL进行探活验证...`);

        // 按优先级排序：优先选择URL更长的（通常签名更完整）
        const sorted = [...urlInfos].sort((a, b) => b.urlLength - a.urlLength);

        // 最多重试指定次数
        const maxRetries = Math.min(sorted.length, this.CONFIG.VIDEO_PROBE_MAX_RETRIES + 1);

        for (let i = 0; i < maxRetries; i++) {
            const urlInfo = sorted[i];
            ApiDebugLog.info(`尝试第${i + 1}个URL: ${urlInfo.filename}`);

            const probeResult = await this.probeVideoUrl(urlInfo.url);

            if (probeResult.valid) {
                // 添加探活结果到urlInfo
                urlInfo.probeResult = probeResult;
                ApiDebugLog.success(`探活成功，选中: ${urlInfo.filename}`);
                return { urlInfo, probeResult };
            }

            ApiDebugLog.warn(`URL不可用，尝试下一个...`);
        }

        // 所有探活都失败，返回空
        ApiDebugLog.error('所有URL探活失败');
        return { urlInfo: null, probeResult: null };
    }
};

// 导出模块
if (typeof module !== 'undefined' && module.exports) {
    module.exports = LmsApi;
}