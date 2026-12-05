// ==UserScript==
// @name         STV Claim (Optimized) - Delay 30s + Error-Triggers-Reload
// @namespace    http://tampermonkey.net/
// @version      2025-06-03.5
// @description  Delay 30s đầu, poll 40s, mọi lỗi đỏ đều reload nếu auto-reload bật
// @author       Ambrose Schulz
// @match        *://sangtacviet.app/truyen/*/1/*/*/
// @match        *://*.sangtacviet.app/truyen/*/1/*/*/
// @match        *://sangtacviet.vip/truyen/*/1/*/*/
// @match        *://*.sangtacviet.vip/truyen/*/1/*/*/
// @match        *://sangtacviet.com/truyen/*/1/*/*/
// @match        *://*.sangtacviet.com/truyen/*/1/*/*/
// @match        *://14.225.254.182/truyen/*/1/*/*/
// @icon         https://www.google.com/s2/favicons?sz=64&domain=sangtacviet.app
// @grant        none
// ==/UserScript==

(function () {
    'use strict';

    /* =================== CONFIG =================== */
    const API_COLLECT    = '/index.php?ngmar=collect';
    const API_CLAIM      = '/index.php?ngmar=fcl';
    const INITIAL_DELAY  = 30000;
    const POLL_MS        = 40000;
    const RELOAD_DELAY   = 3000;
    const COLLECT_PARAM  = 'sajax';
    const SUCCESS_CODE   = 1;
    const VERBOSE        = false;      // false = toast gọn (chỉ success/error/warn/force)
    const TOAST_TTL      = 3000;

    /* =================== CSS =================== */
    const style = document.createElement('style');
    style.innerHTML = `.tippy-content, .tooltip-inner, [id^="popup-info"], .item-info { white-space: pre-line !important; }`;
    document.head.appendChild(style);

    /* =================== LEVEL → MÀU =================== */
    const LEVEL_COLOR = { info: '#007bff', success: '#28a745', warn: '#ffc107', error: '#dc3545' };
    const LEVEL_TEXT  = { info: '#fff',    success: '#fff',    warn: '#212529', error: '#fff'    };

    /* =================== UTILS =================== */
    const saveSetting = (k, v) => localStorage.setItem(k, JSON.stringify(v));
    const getSetting  = (k) => {
        const v = localStorage.getItem(k);
        return v ? JSON.parse(v) : null;
    };

    /* =================== RELOAD SCHEDULER (dedupe) =================== */
    let reloadScheduled = false;

    const scheduleReload = (reason = '') => {
        if (reloadScheduled) return;
        if (getSetting('autoReload') !== true) {
            console.log('[STV] Auto-reload TẮT' + (reason ? ` (${reason})` : ''));
            return;
        }
        reloadScheduled = true;
        console.warn('[STV] Reload sau', RELOAD_DELAY, 'ms' + (reason ? ` (${reason})` : ''));
        setTimeout(() => location.reload(), RELOAD_DELAY);
    };

    /* =================== NOTIFY =================== */
    const notify = (level, msg, { force = false } = {}) => {
        const tag = `[STV][${level.toUpperCase()}]`;
        if (level === 'error') console.error(tag, msg);
        else if (level === 'warn') console.warn(tag, msg);
        else console.log(tag, msg);

        // Lỗi đỏ → luôn schedule reload (nếu autoReload bật)
        if (level === 'error') {
            const willReload = getSetting('autoReload') === true && !reloadScheduled;
            msg = msg + (willReload ? `\n⏳ Reload sau ${RELOAD_DELAY / 1000}s` : '\n⏸ Auto-reload TẮT');
            scheduleReload('notify error');
        }

        // Toast: lỗi luôn hiện; info/warn/success chỉ hiện khi VERBOSE hoặc force
        if (!force && !VERBOSE && level !== 'error') return;

        let box = document.getElementById('tm-toast-container');
        if (!box) {
            box = document.createElement('div');
            box.id = 'tm-toast-container';
            Object.assign(box.style, { position: 'fixed', top: '20px', right: '20px', zIndex: 9999, maxWidth: '400px' });
            document.body.appendChild(box);
        }
        const t = document.createElement('div');
        t.textContent = msg;
        Object.assign(t.style, {
            background: LEVEL_COLOR[level],
            color: LEVEL_TEXT[level],
            padding: '8px 12px',
            marginTop: '8px',
            borderRadius: '5px',
            fontSize: '13px',
            boxShadow: '0 2px 6px rgba(0,0,0,0.25)',
            transition: 'opacity 0.5s ease',
            wordBreak: 'break-word',
            whiteSpace: 'pre-line'
        });
        box.appendChild(t);

        const ttl = level === 'error' ? TOAST_TTL + 2000 : TOAST_TTL;
        setTimeout(() => {
            t.style.opacity = '0';
            setTimeout(() => t.remove(), 500);
        }, ttl);
    };

    /* =================== LOCAL STORAGE =================== */
    const saveItem = (name, type) => {
        const safeName = name ? String(name) : 'Vật phẩm ẩn/Lỗi tên';
        const items = JSON.parse(localStorage.getItem('collectedItems') || '[]');
        const ts = Date.now();
        const idx = items.findIndex(it => it.name === safeName);
        if (idx !== -1) {
            items[idx].timestamp = ts;
            items[idx].count = (items[idx].count || 1) + 1;
            if (type) items[idx].type = type;
        } else {
            items.push({ name: safeName, timestamp: ts, count: 1, type });
        }
        localStorage.setItem('collectedItems', JSON.stringify(items));
    };

    /* =================== NETWORK =================== */
    const postForm = async (url, params, label = 'REQ') => {
        const paramStr = new URLSearchParams(params).toString();
        const shortUrl = url.replace(window.location.origin, '');
        notify('info', `→ ${label} ${shortUrl} [${paramStr}]`);

        try {
            const res = await fetch(url, {
                method: 'POST',
                body: new URLSearchParams(params),
                credentials: 'include'
            });
            const httpStatus = res.status;
            const text = await res.text();

            if (!text || !text.trim() || text === 'undefined') {
                notify('warn', `← ${label} ${httpStatus} body rỗng`);
                return { code: 0, err: 'Empty response', httpStatus };
            }

            let parsed;
            try {
                parsed = JSON.parse(text);
            } catch {
                notify('error', `← ${label} ${httpStatus} JSON lỗi: ${text.slice(0, 120)}`);
                return { code: 0, err: 'Invalid JSON', raw: text, httpStatus };
            }

            notify('info', `← ${label} ${httpStatus} ${JSON.stringify(parsed).slice(0, 200)}`);
            return parsed;

        } catch (err) {
            notify('error', `← ${label} FETCH FAILED: ${err?.message || err}`);
            return { code: 0, err: String(err?.message || err) };
        }
    };

    /* =================== UI BUTTONS =================== */
    const createSettingButton = () => {
        const current = getSetting('autoReload');
        const btn = document.createElement('button');
        btn.id = 'settingBtn';
        btn.textContent = '⚙️';
        Object.assign(btn.style, {
            position: 'fixed', bottom: '70px', left: '0px', padding: '10px',
            background: current ? '#28a745' : '#dc3545', color: '#fff',
            border: 'none', cursor: 'pointer', borderRadius: '5px'
        });
        btn.onclick = () => {
            const next = !(getSetting('autoReload') || false);
            saveSetting('autoReload', next);
            btn.style.background = next ? '#28a745' : '#dc3545';
            notify('info', 'Auto-reload: ' + (next ? 'BẬT' : 'TẮT'), { force: true });
        };
        document.body.appendChild(btn);
    };

    const createShowButton = () => {
        const btn = document.createElement('button');
        btn.textContent = '🗃';
        Object.assign(btn.style, {
            position: 'fixed', bottom: '20px', left: '0px', padding: '10px',
            background: '#007bff', color: '#fff', border: 'none',
            cursor: 'pointer', borderRadius: '5px'
        });
        btn.onclick = showItemList;
        document.body.appendChild(btn);
    };

    function showItemList() {
        const items = JSON.parse(localStorage.getItem('collectedItems') || '[]');
        if (items.length === 0) return alert('Không có vật phẩm nào!');

        const grouped = items.reduce((acc, curr) => {
            let key = (curr && curr.name) ? String(curr.name) : 'Vật phẩm ẩn/Lỗi tên';
            if (curr.type == 3) key = 'Công Pháp (Các loại)';
            else if (curr.type == 4) key = 'Võ Kỹ (Các loại)';
            else {
                if (key.includes('Đan')) key = 'Đan dược';
                else if (['Kiếm Pháp', 'Chưởng', 'vũ kỹ', 'Thân pháp', 'Cước', 'Đao'].some(k => key.toLowerCase().includes(k.toLowerCase()))) key = 'Võ Kỹ (Các loại)';
                else if (['Tàn quyển', 'thần công', 'bí kỹ', 'bí pháp', 'Luyện thể', 'Quyết', 'Điển', 'Công Pháp', 'Tâm Pháp'].some(k => key.toLowerCase().includes(k.toLowerCase()))) key = 'Công Pháp (Các loại)';
                else if (key.includes('Linh Thạch')) key = 'Linh Thạch';
                else if (key.includes('Pháp Tắc')) key = 'Pháp Tắc';
            }
            if (!acc[key]) acc[key] = { count: 0, lastTimestamp: 0 };
            acc[key].count += (curr.count || 1);
            if (curr.timestamp > acc[key].lastTimestamp) acc[key].lastTimestamp = curr.timestamp;
            return acc;
        }, {});

        const sorted = Object.keys(grouped)
            .map(name => ({ name, count: grouped[name].count, lastTimestamp: grouped[name].lastTimestamp }))
            .sort((a, b) => b.lastTimestamp - a.lastTimestamp);

        let listDiv = document.getElementById('itemList');
        if (!listDiv) {
            listDiv = document.createElement('div');
            listDiv.id = 'itemList';
            document.body.appendChild(listDiv);
        }
        Object.assign(listDiv.style, {
            position: 'fixed', bottom: '60px', left: '20px', padding: '10px', background: '#fff',
            border: '1px solid #ddd', boxShadow: '0px 2px 6px rgba(0,0,0,0.2)', borderRadius: '5px',
            width: '400px', maxHeight: '700px', overflowY: 'auto', zIndex: 10000, display: 'block'
        });

        listDiv.innerHTML = '';
        const title = document.createElement('strong');
        title.textContent = 'Danh sách vật phẩm:';
        listDiv.appendChild(title);

        sorted.forEach((item, i) => {
            const timeStr = new Date(item.lastTimestamp).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
            const p = document.createElement('p');
            // ✅ ĐÃ FIX: dùng ${} thay vì in literal
            p.textContent = `${i + 1}. ${item.name} (x${item.count}) · ${timeStr}`;
            listDiv.appendChild(p);
        });

        const btnStyle = { marginTop: '10px', padding: '5px', color: '#fff', border: 'none', cursor: 'pointer', borderRadius: '5px' };

        const clearBtn = document.createElement('button');
        clearBtn.textContent = '🗑 Xóa';
        Object.assign(clearBtn.style, btnStyle, { background: '#dc3545' });
        clearBtn.onclick = () => { localStorage.removeItem('collectedItems'); listDiv.remove(); alert('Đã xóa!'); };

        const closeBtn = document.createElement('button');
        closeBtn.textContent = '❌ Đóng';
        Object.assign(closeBtn.style, btnStyle, { background: '#6c757d', marginLeft: '5px' });
        closeBtn.onclick = () => listDiv.style.display = 'none';

        listDiv.append(clearBtn, closeBtn);
    }

    /* =================== RENAME LOGIC =================== */
    const computeRename = (item) => {
        let finalName = item.name ? item.name.replace(/<[^>]*>/g, '').trim() : '';
        let rawInfo  = item.info ? item.info.replace(/<[^>]*>/g, '').trim() : '';
        // ✅ ĐÃ FIX: '$1' thay vì '1' (giữ lại nhóm capture "Tăng X%...")
        let finalInfo = rawInfo.replace(/^.*?(Tăng\s*\d+%.*)/is, '$1');

        if (item.type == 3 || item.type == 4) {
            if (finalName.includes('Công Pháp')) {
                finalName = 'Vĩnh Hằng Ma Thiên Lục';
                finalInfo = `Ma thiên nhất lục trấn huyền tông,
Quán cổ thông kim khí tự long.
Huyết dẫn hoàng tuyền khai tuệ mạch,
Hồn quy thái cực luyện thần phong.
Tâm dung vạn tượng phi sinh diệt,
Thức phá thiên ma ngộ sắc không.
Bất diệt bất sinh hà vấn đạo,
Vĩnh Hằng nguyên tại ngã tâm trung.\n\n` + finalInfo;
            } else if (finalName.includes('Tàn quyển')) {
                finalName = 'Vĩnh Hằng Chân Đồ';
                finalInfo = `Cửu thiên rớt xuống nửa trang thư,
Nét chữ mờ phai, lửa tận hư.
Một góc xiêm y còn đọng khí,
Ba dòng tâm pháp đã tiêu từ.
Kẻ tu lạc lối tìm chân tướng,
Người ngộ thương cung lạc cõi bờ.
Nếu hỏi Vĩnh Hằng sao khuyết bóng,
Tàn chương vô tự mới là mơ.\n\n` + finalInfo;
            } else if (finalName.includes('Công kích vũ kỹ')) {
                finalName = 'Phá Thiên Cửu Thức Thương';
                finalInfo = `Nhất thương phá giới động càn khôn
Cửu thức liên hoàn diệt quỷ hồn
Thế tự lưu tinh xuyên vạn vật
Khí như lôi điện chấn thiên môn
Phong vân tụ hội thân như ảnh
Nhật nguyệt luân hồi huyết hóa tồn
Sát khí trùng thiên kinh vạn cổ
Đồ long diệt thánh lập uy tôn\n\n` + finalInfo;
            } else if (finalName.includes('Công kích bí kỹ')) {
                finalName = 'Xạ Nhật Thần Cung';
                finalInfo = `Thần cung huyết huyễn quán hằng tinh
Nhất tiễn xuyên phá cửu trùng minh
Vãn nguyệt vi dực xuyên thiên giới
Dẫn tâm vi diễm phần quỷ thành
Huyền nhất thanh thiên địa động
Trùng quang thiểm thước nhật hà kinh
Vô hình tiễn khí khu sinh tử
Duy lưu thiên nam đại bàng hình.\n\n` + finalInfo;
            } else if (finalName.includes('Thân pháp')) {
                finalName = 'Huyễn Ảnh Thần Tung';
                finalInfo = `Vạn lý trường đồ vạn lý trần
Thân như ảnh mạc huyễn nhân
Phong vân tùy ý thi triển diệu
Bá giả phiêu dao nhập khách trần.\n\n` + finalInfo;
            } else if (finalName.includes('Tinh thần bí pháp')) {
                finalName = 'Nhiếp Hư Thần Niệm';
                finalInfo = `Thần du thái hư phá mê tân
Tróc nguyệt vu thiên, cầm quỷ thần
Nhất niệm vô thanh tham cửu u
Thiên tâm hữu ảnh chiếu mê tâm
Hư không đạp lãng tầm chân ngã
Vũ trụ tuần hoàn định phách linh
Thùy vị thần niệm vô sát lực
Vị tằng tiếp xứ vô biên minh.\n\n` + finalInfo;
            } else if (finalName.includes('Luyện thể thần công')) {
                finalName = 'Thần Tượng Kinh';
                finalInfo = `Đại Tượng Vô Hình Tượng Thiên Tượng
Chân Tượng Vô Tâm Tượng Tượng Nguyên\n\n` + finalInfo;
            } else if (finalName.includes('Luyện thể công pháp')) {
                finalName = 'Linh Cốt Luyện Thể Pháp';
                finalInfo = `Thân thể dĩ Linh khí luyện hóa
Cốt cách dĩ Linh khí ma luyện
Toàn thân linh lực cuồn cuộn,
Bách khiếu linh khí thông suốt,
Tâm thần hằng định,
Mệnh mạch trường tồn,
Cửu khiếu linh thông,
Bách mạch thông lưu,
Bách mạch linh thông.\n\n` + finalInfo;
            } else if (finalName.includes('Phòng ngự vũ kỹ')) {
                finalName = 'Thiên Cương Hộ Thể Thuẫn';
                finalInfo = `Thiên Cương mười tám trận,
Hỗn Độn sáu mươi bốn thế.
Dịch chuyển bốn phương là "Thiên"
Khí phách tung hoành là "Cương"
Nhất khí hóa tam thanh, tam thanh sinh vạn vật
Ngũ hành tương sinh, tương khắc
Kình lực tuần hoàn, vô cùng vô tận
Cương khí nương theo thân pháp, uy vũ vô song\n\n` + finalInfo;
            }
        }

        if (!finalName) finalName = 'Vật phẩm vô danh';
        return { finalName, finalInfo };
    };

    /* =================== MAIN POLL =================== */
    let isPolling = false;

    const pollForItems = async () => {
        if (reloadScheduled) {
            console.log('[STV] ⏸ Đang chờ reload — bỏ qua poll');
            return;
        }
        if (isPolling) {
            notify('warn', 'Bỏ qua vòng poll (vòng trước chưa xong)');
            return;
        }
        isPolling = true;

        try {
            const origin = window.location.origin;

            // 1) COLLECT
            const item = await postForm(
                origin + API_COLLECT,
                { [COLLECT_PARAM]: 'collect' },
                'COLLECT'
            );

            if (!item || !item.type) {
                notify('info', '— chưa có vật phẩm');
                return;
            }

            // ✅ ĐÃ FIX: template literal đúng
            notify('info', `🎁 ${item.name || '?'} [t${item.type}, lv ${item.level ?? '?'}]`);

            // 2) CLAIM
            const { finalName, finalInfo } = computeRename(item);
            const chapterId = window.location.href.replace(/\/$/, '').split('/').pop();

            const claimRes = await postForm(
                origin + API_CLAIM,
                {
                    ajax: 'fcollect',
                    c: chapterId,
                    newname: finalName,
                    newinfo: finalInfo
                },
                'CLAIM'
            );

            // 3) XỬ LÝ KẾT QUẢ
            if (claimRes && claimRes.code == SUCCESS_CODE) {
                saveItem(finalName, item.type);
                notify('success', `✅ ${finalName}`, { force: true });
            } else {
                // ✅ ĐÃ FIX: template literal đúng
                notify('error', `❌ Claim lỗi: ${claimRes?.err || claimRes?.msg || 'Unknown'} (code ${claimRes?.code ?? '?'})`);
            }
        } catch (e) {
            console.error('[STV] Script Error:', e);
            notify('error', `💥 ${e?.message || e}`);
        } finally {
            isPolling = false;
            const btn = document.querySelector('.btn.btn-info');
            if (btn && btn.textContent.trim() === 'Nhặt bảo') btn.remove();
        }
    };

    /* =================== INIT =================== */
    createShowButton();
    createSettingButton();

    notify('info', `🚀 STV Claim — poll sau ${INITIAL_DELAY / 1000}s (mỗi ${POLL_MS / 1000}s)`, { force: true });

    setTimeout(() => {
        if (reloadScheduled) return;
        pollForItems();
        setInterval(pollForItems, POLL_MS);
        console.log('[STV] ⏱ Bắt đầu chu kỳ poll');
    }, INITIAL_DELAY);
})();
