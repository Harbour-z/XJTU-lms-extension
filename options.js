/**
 * ============================================================
 * Claude Code XJTU LMS Extension - Options Script
 * ============================================================
 */

// ============================================
// 工具函数
// ============================================

const Utils = {
    async sendMessage(type, data = {}) {
        return new Promise((resolve, reject) => {
            chrome.runtime.sendMessage({ type, data }, (response) => {
                if (chrome.runtime.lastError) {
                    reject(new Error(chrome.runtime.lastError.message));
                } else {
                    resolve(response);
                }
            });
        });
    },

    formatDate(isoString) {
        if (!isoString) return '-';
        const date = new Date(isoString);
        return date.toLocaleString('zh-CN');
    }
};

// ============================================
// 选项页面管理器
// ============================================

class OptionsManager {
    constructor() {
        this.currentSection = 'general';
        this.settings = {};
        this.scripts = [];
        this.downloads = [];
        this.logs = [];
    }

    async init() {
        this.bindNavigation();
        this.bindEvents();
        await this.loadSettings();
        await this.loadScripts();
        await this.loadDownloads();
        await this.loadLogs();
    }

    // ============================================
    // 导航
    // ============================================

    bindNavigation() {
        const navItems = document.querySelectorAll('.nav-item');
        const sections = document.querySelectorAll('.section');

        navItems.forEach(item => {
            item.addEventListener('click', (e) => {
                e.preventDefault();
                const sectionId = item.dataset.section;

                // 更新导航状态
                navItems.forEach(n => n.classList.remove('active'));
                item.classList.add('active');

                // 更新内容区域
                sections.forEach(s => s.classList.remove('active'));
                document.getElementById(sectionId)?.classList.add('active');

                this.currentSection = sectionId;
            });
        });
    }

    // ============================================
    // 事件绑定
    // ============================================

    bindEvents() {
        // 保存设置
        document.getElementById('btn-save-settings')?.addEventListener('click', () => {
            this.saveSettings();
        });

        // 脚本管理
        document.getElementById('btn-add-script')?.addEventListener('click', () => {
            this.showScriptEditor();
        });

        document.getElementById('btn-import-script')?.addEventListener('click', () => {
            this.importScript();
        });

        // 下载管理
        document.getElementById('btn-refresh-downloads')?.addEventListener('click', () => {
            this.loadDownloads();
        });

        document.getElementById('btn-clear-downloads')?.addEventListener('click', () => {
            this.clearDownloads();
        });

        // 日志
        document.getElementById('btn-refresh-logs')?.addEventListener('click', () => {
            this.loadLogs();
        });

        document.getElementById('btn-export-logs')?.addEventListener('click', () => {
            this.exportLogs();
        });

        document.getElementById('btn-clear-logs')?.addEventListener('click', () => {
            this.clearLogs();
        });
    }

    // ============================================
    // 设置管理
    // ============================================

    async loadSettings() {
        try {
            const response = await Utils.sendMessage('get_settings');
            this.settings = response?.settings || {};

            // 填充表单
            document.getElementById('download-path').value = this.settings.downloadPath || 'XJTU_LMS';
            document.getElementById('filename-format').value = this.settings.fileNameFormat || 'course_title';
            document.getElementById('concurrent').value = this.settings.concurrent || 3;
            document.getElementById('retry-count').value = this.settings.retryCount || 3;
            document.getElementById('show-notifications').checked = this.settings.showNotifications !== false;
        } catch (error) {
            console.error('加载设置失败:', error);
        }
    }

    async saveSettings() {
        const settings = {
            downloadPath: document.getElementById('download-path').value,
            fileNameFormat: document.getElementById('filename-format').value,
            concurrent: parseInt(document.getElementById('concurrent').value),
            retryCount: parseInt(document.getElementById('retry-count').value),
            showNotifications: document.getElementById('show-notifications').checked
        };

        try {
            await Utils.sendMessage('update_settings', settings);
            this.settings = settings;

            const status = document.getElementById('save-status');
            status.textContent = '设置已保存';
            setTimeout(() => status.textContent = '', 2000);
        } catch (error) {
            alert('保存失败: ' + error.message);
        }
    }

    // ============================================
    // 脚本管理
    // ============================================

    async loadScripts() {
        try {
            const response = await Utils.sendMessage('get_scripts');
            this.scripts = response?.scripts || [];
            this.renderScriptsTable();
        } catch (error) {
            console.error('加载脚本失败:', error);
        }
    }

    renderScriptsTable() {
        const tbody = document.getElementById('scripts-tbody');
        if (!tbody) return;

        if (this.scripts.length === 0) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="5" style="text-align: center; color: var(--text-muted); padding: 40px;">
                        暂无脚本，点击"添加脚本"创建新脚本
                    </td>
                </tr>
            `;
            return;
        }

        tbody.innerHTML = this.scripts.map(script => `
            <tr data-id="${script.id}">
                <td>
                    <span class="status-badge ${script.enabled ? 'enabled' : 'disabled'}">
                        ${script.enabled ? '已启用' : '已禁用'}
                    </span>
                </td>
                <td><strong>${script.name}</strong></td>
                <td>${script.type === 'custom' ? '自定义' : '内置'}</td>
                <td><code>${(script.matchPatterns || []).join(', ')}</code></td>
                <td>
                    <button class="btn btn-sm btn-secondary" onclick="optionsManager.toggleScript('${script.id}')">
                        ${script.enabled ? '禁用' : '启用'}
                    </button>
                    ${script.type === 'custom' ? `
                        <button class="btn btn-sm btn-secondary" onclick="optionsManager.editScript('${script.id}')">编辑</button>
                        <button class="btn btn-sm btn-danger" onclick="optionsManager.deleteScript('${script.id}')">删除</button>
                    ` : ''}
                </td>
            </tr>
        `).join('');
    }

    async toggleScript(id) {
        try {
            await Utils.sendMessage('toggle_script', { id });
            await this.loadScripts();
        } catch (error) {
            console.error('切换脚本状态失败:', error);
        }
    }

    showScriptEditor(script = null) {
        const modal = document.createElement('div');
        modal.className = 'modal-overlay';
        modal.innerHTML = `
            <div class="modal-content" style="width: 600px; max-height: 80vh; overflow-y: auto;">
                <h3 style="margin-bottom: 20px;">${script ? '编辑脚本' : '添加脚本'}</h3>
                <div class="form-group" style="margin-bottom: 16px;">
                    <label style="display: block; margin-bottom: 6px; font-weight: 500;">脚本名称</label>
                    <input type="text" id="script-name" value="${script?.name || ''}" placeholder="输入脚本名称"
                           style="width: 100%; padding: 8px 12px; border: 1px solid var(--border-color); border-radius: 6px;">
                </div>
                <div class="form-group" style="margin-bottom: 16px;">
                    <label style="display: block; margin-bottom: 6px; font-weight: 500;">脚本描述</label>
                    <input type="text" id="script-desc" value="${script?.description || ''}" placeholder="输入脚本描述"
                           style="width: 100%; padding: 8px 12px; border: 1px solid var(--border-color); border-radius: 6px;">
                </div>
                <div class="form-group" style="margin-bottom: 16px;">
                    <label style="display: block; margin-bottom: 6px; font-weight: 500;">匹配URL (每行一个)</label>
                    <textarea id="script-match" rows="3" placeholder="https://lms.xjtu.edu.cn/course/*"
                              style="width: 100%; padding: 8px 12px; border: 1px solid var(--border-color); border-radius: 6px;">${(script?.matchPatterns || []).join('\n')}</textarea>
                </div>
                <div class="form-group" style="margin-bottom: 16px;">
                    <label style="display: block; margin-bottom: 6px; font-weight: 500;">脚本代码</label>
                    <textarea id="script-code" rows="10" placeholder="// JavaScript代码"
                              style="width: 100%; padding: 8px 12px; border: 1px solid var(--border-color); border-radius: 6px; font-family: monospace;">${script?.code || ''}</textarea>
                </div>
                <div style="display: flex; gap: 12px; justify-content: flex-end;">
                    <button class="btn btn-secondary" onclick="this.closest('.modal-overlay').remove()">取消</button>
                    <button class="btn btn-primary" id="btn-save-script">保存</button>
                </div>
            </div>
        `;

        document.body.appendChild(modal);

        modal.querySelector('#btn-save-script').onclick = async () => {
            const name = document.getElementById('script-name').value.trim();
            const description = document.getElementById('script-desc').value.trim();
            const matchPatterns = document.getElementById('script-match').value.split('\n').map(s => s.trim()).filter(s => s);
            const code = document.getElementById('script-code').value;

            if (!name) {
                alert('请输入脚本名称');
                return;
            }

            try {
                const data = {
                    id: script?.id,
                    name,
                    description,
                    matchPatterns,
                    code,
                    type: 'custom'
                };

                await Utils.sendMessage('add_script', data);
                modal.remove();
                await this.loadScripts();
            } catch (error) {
                alert('保存失败: ' + error.message);
            }
        };
    }

    async editScript(id) {
        const script = this.scripts.find(s => s.id === id);
        if (script) {
            this.showScriptEditor(script);
        }
    }

    async deleteScript(id) {
        if (!confirm('确定要删除此脚本吗？')) return;

        try {
            await Utils.sendMessage('delete_script', { id });
            await this.loadScripts();
        } catch (error) {
            console.error('删除脚本失败:', error);
        }
    }

    async importScript() {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.js,.user.js';

        input.onchange = async (e) => {
            const file = e.target.files[0];
            if (!file) return;

            const content = await file.text();
            // 解析UserScript头部
            const metadata = this.parseUserScript(content);

            try {
                await Utils.sendMessage('add_script', {
                    name: metadata.name || file.name,
                    description: metadata.description || '',
                    matchPatterns: metadata.matches || [],
                    code: content,
                    type: 'custom'
                });
                await this.loadScripts();
            } catch (error) {
                alert('导入失败: ' + error.message);
            }
        };

        input.click();
    }

    parseUserScript(content) {
        const metadata = {
            name: '',
            description: '',
            matches: []
        };

        const match = content.match(/\/\/ ==UserScript==([\s\S]*?)\/\/ ==\/UserScript==/);
        if (match) {
            const header = match[1];
            const nameMatch = header.match(/@name\s+(.+)/);
            const descMatch = header.match(/@description\s+(.+)/);
            const matchesMatch = header.match(/@match\s+(.+)/g);

            if (nameMatch) metadata.name = nameMatch[1].trim();
            if (descMatch) metadata.description = descMatch[1].trim();
            if (matchesMatch) {
                metadata.matches = matchesMatch.map(m => m.replace('@match ', '').trim());
            }
        }

        return metadata;
    }

    // ============================================
    // 下载管理
    // ============================================

    async loadDownloads() {
        try {
            const response = await Utils.sendMessage('get_downloads');
            this.downloads = response?.downloads || [];
            this.renderDownloadsTable();
        } catch (error) {
            console.error('加载下载列表失败:', error);
        }
    }

    renderDownloadsTable() {
        const tbody = document.getElementById('downloads-tbody');
        if (!tbody) return;

        if (this.downloads.length === 0) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="5" style="text-align: center; color: var(--text-muted); padding: 40px;">
                        暂无下载记录
                    </td>
                </tr>
            `;
            return;
        }

        tbody.innerHTML = this.downloads.map(download => `
            <tr>
                <td>${download.filename}</td>
                <td><span class="status-badge ${download.status}">${this.getStatusText(download.status)}</span></td>
                <td>
                    ${download.status === 'downloading' ? `
                        <div style="display: flex; align-items: center; gap: 8px;">
                            <div class="progress-bar"><div class="progress-fill" style="width: ${download.progress}%"></div></div>
                            <span>${download.progress}%</span>
                        </div>
                    ` : '-'}
                </td>
                <td>${Utils.formatDate(download.startTime)}</td>
                <td>
                    ${download.status === 'downloading' ? `
                        <button class="btn btn-sm btn-danger" onclick="optionsManager.cancelDownload('${download.chromeDownloadId}')">取消</button>
                    ` : ''}
                </td>
            </tr>
        `).join('');
    }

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

    async cancelDownload(id) {
        try {
            await Utils.sendMessage('cancel_download', { id });
            await this.loadDownloads();
        } catch (error) {
            console.error('取消下载失败:', error);
        }
    }

    async clearDownloads() {
        this.downloads = this.downloads.filter(d => d.status === 'downloading');
        this.renderDownloadsTable();
    }

    // ============================================
    // 日志管理
    // ============================================

    async loadLogs() {
        try {
            const response = await Utils.sendMessage('get_logs');
            this.logs = response?.logs || [];
            this.renderLogs();
        } catch (error) {
            console.error('加载日志失败:', error);
        }
    }

    renderLogs() {
        const container = document.getElementById('logs-container');
        if (!container) return;

        if (this.logs.length === 0) {
            container.innerHTML = '<div style="color: #666; text-align: center; padding: 40px;">暂无日志</div>';
            return;
        }

        container.innerHTML = this.logs.map(log => `
            <div class="log-entry ${log.level.toLowerCase()}">
                [${log.timestamp}] [${log.level}] ${log.message}
            </div>
        `).join('');
    }

    async exportLogs() {
        const content = this.logs.map(log =>
            `[${log.timestamp}] [${log.level}] ${log.message}`
        ).join('\n');

        const blob = new Blob([content], { type: 'text/plain' });
        const url = URL.createObjectURL(blob);

        try {
            await chrome.downloads.download({
                url,
                filename: `xjtu-lms-log-${new Date().toISOString().slice(0, 10)}.txt`
            });
        } catch (error) {
            console.error('导出日志失败:', error);
        }
    }

    async clearLogs() {
        if (!confirm('确定要清空所有日志吗？')) return;

        try {
            await Utils.sendMessage('clear_logs');
            this.logs = [];
            this.renderLogs();
        } catch (error) {
            console.error('清空日志失败:', error);
        }
    }
}

// ============================================
// 初始化
// ============================================

let optionsManager;

document.addEventListener('DOMContentLoaded', async () => {
    optionsManager = new OptionsManager();
    await optionsManager.init();
});