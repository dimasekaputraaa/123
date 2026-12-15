/**
 * Admin Dashboard Logic
 * - Supabase Auth Guard (Email & Password)
 * - Mode 1: Live Signature Wall (Realtime UPDATE/INSERT, max 40 active DOM cards + Load More, Fullscreen)
 * - Mode 2: Monitoring & Participant Management Table (Search, Filter, Pagination 25/50/100, SheetJS Import/Export, Reset)
 */

(function () {
    'use strict';

    const WALL_PAGE_SIZE = 40;
    const IMPORT_BATCH_SIZE = 100;
    const { supabaseClient, isSupabaseConfigured } = window.APP_CONFIG || {};

    // DOM Elements - Views
    const elConfigWarning = document.getElementById('admin-config-warning');
    const elLoadingView = document.getElementById('admin-loading-view');
    const elLoginView = document.getElementById('admin-login-view');
    const elDashboardView = document.getElementById('admin-dashboard-view');

    // DOM Elements - Login
    const elLoginForm = document.getElementById('admin-login-form');
    const elAdminEmailInput = document.getElementById('admin-email');
    const elAdminPasswordInput = document.getElementById('admin-password');
    const elLoginError = document.getElementById('admin-login-error');
    const elLoginErrorText = document.getElementById('admin-login-error-text');
    const elBtnAdminLogin = document.getElementById('btn-admin-login');

    // DOM Elements - Header & Tabs
    const elAdminUserEmail = document.getElementById('admin-user-email');
    const elBtnAdminLogout = document.getElementById('btn-admin-logout');
    const elRealtimeDot = document.getElementById('realtime-dot');
    const elRealtimeLabel = document.getElementById('realtime-label');
    const elTabWall = document.getElementById('tab-wall');
    const elTabTable = document.getElementById('tab-table');
    const elPanelWall = document.getElementById('panel-wall');
    const elPanelTable = document.getElementById('panel-table');

    // DOM Elements - Wall
    const elWallProgressText = document.getElementById('wall-progress-text');
    const elWallProgressPercent = document.getElementById('wall-progress-percent');
    const elWallProgressBar = document.getElementById('wall-progress-bar');
    const elWallSiteStats = document.getElementById('wall-site-stats');
    const elWallSearch = document.getElementById('wall-search');
    const elWallEmpty = document.getElementById('wall-empty');
    const elWallGrid = document.getElementById('wall-grid');
    const elWallLoadMoreWrap = document.getElementById('wall-load-more-wrap');
    const elBtnWallLoadMore = document.getElementById('btn-wall-load-more');
    const elBtnFullscreen = document.getElementById('btn-fullscreen');
    const elBtnExitFullscreen = document.getElementById('btn-exit-fullscreen');

    // DOM Elements - Table & Excel
    const elStatTotalParticipants = document.getElementById('stat-total-participants');
    const elStatSignedParticipants = document.getElementById('stat-signed-participants');
    const elStatUnsignedParticipants = document.getElementById('stat-unsigned-participants');
    const elStatTotalSites = document.getElementById('stat-total-sites');
    const elAdminSitesWrap = document.getElementById('admin-sites-wrap');
    const elAdminSitesList = document.getElementById('admin-sites-list');
    const elImportFileInput = document.getElementById('import-file-input');
    const elBtnImportExcel = document.getElementById('btn-import-excel');
    const elBtnDownloadTemplate = document.getElementById('btn-download-template');
    const elBtnExportReport = document.getElementById('btn-export-report');
    const elBtnRefreshData = document.getElementById('btn-refresh-data');
    const elTableSearch = document.getElementById('table-search');
    const elTableFilterStatus = document.getElementById('table-filter-status');
    const elTablePageSize = document.getElementById('table-page-size');
    const elTableBody = document.getElementById('table-body');
    const elTableInfo = document.getElementById('table-info');
    const elBtnPrevPage = document.getElementById('btn-prev-page');
    const elBtnNextPage = document.getElementById('btn-next-page');
    const elTablePageIndicator = document.getElementById('table-page-indicator');

    // Application State
    let participants = []; // Master list of all participants
    let sites = []; // Master list of registered sites
    let wallLimit = WALL_PAGE_SIZE;
    let currentPage = 1;
    let pageSize = 25;
    let searchQuery = '';
    let wallSearchQuery = '';
    let filterStatus = 'all';
    let realtimeChannel = null;
    let newlySignedIds = new Set();

    function refreshIcons() {
        if (window.lucide) {
            window.lucide.createIcons();
        }
    }

    function escapeHtml(str) {
        if (str === null || str === undefined) return '';
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function formatDateTime(isoString) {
        if (!isoString) return '-';
        try {
            return new Intl.DateTimeFormat('id-ID', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit'
            }).format(new Date(isoString));
        } catch {
            return isoString;
        }
    }

    function formatShortTime(isoString) {
        if (!isoString) return '-';
        try {
            return new Intl.DateTimeFormat('id-ID', {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit'
            }).format(new Date(isoString));
        } catch {
            return isoString;
        }
    }

    function showView(viewName) {
        elLoadingView.classList.add('hidden');
        elLoginView.classList.add('hidden');
        elDashboardView.classList.add('hidden');

        if (viewName === 'loading') elLoadingView.classList.remove('hidden');
        if (viewName === 'login') elLoginView.classList.remove('hidden');
        if (viewName === 'dashboard') elDashboardView.classList.remove('hidden');
        refreshIcons();
    }

    function switchTab(mode) {
        if (mode === 'wall') {
            elPanelWall.classList.remove('hidden');
            elPanelTable.classList.add('hidden');
            elTabWall.classList.add('border-[#0F172A]', 'text-[#0F172A]', 'bg-white');
            elTabWall.classList.remove('border-transparent', 'text-slate-500');
            elTabTable.classList.remove('border-[#0F172A]', 'text-[#0F172A]', 'bg-white');
            elTabTable.classList.add('border-transparent', 'text-slate-500');
        } else {
            elPanelTable.classList.remove('hidden');
            elPanelWall.classList.add('hidden');
            elTabTable.classList.add('border-[#0F172A]', 'text-[#0F172A]', 'bg-white');
            elTabTable.classList.remove('border-transparent', 'text-slate-500');
            elTabWall.classList.remove('border-[#0F172A]', 'text-[#0F172A]', 'bg-white');
            elTabWall.classList.add('border-transparent', 'text-slate-500');
        }
        refreshIcons();
    }

    async function loadAllSites() {
        if (!supabaseClient) return;

        const { data, error } = await supabaseClient
            .from('sites')
            .select('id, name')
            .order('name', { ascending: true });

        if (!error) {
            sites = data || [];
            renderSitesSummary();
            renderWall();
        }
    }

    function renderSitesSummary() {
        if (elStatTotalSites) {
            elStatTotalSites.textContent = String(sites.length);
        }
        if (elAdminSitesWrap && elAdminSitesList) {
            if (sites.length === 0) {
                elAdminSitesWrap.classList.add('hidden');
                elAdminSitesList.innerHTML = '';
            } else {
                elAdminSitesWrap.classList.remove('hidden');
                elAdminSitesList.innerHTML = sites
                    .map(
                        (s) =>
                            `<span class="px-2.5 py-1 border border-[#E2E8F0] bg-[#F8FAFC] text-xs font-medium text-[#0F172A] rounded-none">${escapeHtml(s.name)}</span>`
                    )
                    .join('');
            }
        }
    }

    // Fetch all participants
    async function loadAllParticipants() {
        if (!supabaseClient) return;

        const { data, error } = await supabaseClient
            .from('participants')
            .select('*')
            .order('created_at', { ascending: false });

        if (error) {
            await window.Swal.fire({
                icon: 'error',
                title: 'Gagal Memuat Data',
                text: error.message,
                confirmButtonColor: '#0F172A'
            });
            return;
        }

        participants = data || [];
        renderWall();
        renderTable();
    }

    // =========================================================================
    // MODE 1: Live Signature Wall
    // =========================================================================

    function renderWall() {
        const totalCount = participants.length;
        const allSigned = participants
            .filter((p) => p.has_signed && p.signature_url)
            .sort((a, b) => new Date(b.signed_at || 0) - new Date(a.signed_at || 0));

        const signedCount = allSigned.length;
        const percent = totalCount > 0 ? Math.round((signedCount / totalCount) * 100) : 0;

        elWallProgressText.textContent = `${signedCount} / ${totalCount} Peserta Telah Bertanda Tangan`;
        elWallProgressPercent.textContent = `${percent}%`;
        elWallProgressBar.style.width = `${percent}%`;

        // Render per-site live stats strip
        if (elWallSiteStats) {
            const siteCounts = new Map();
            sites.forEach((s) => siteCounts.set(s.name, 0));
            allSigned.forEach((p) => {
                const siteName = p.department || 'Lainnya';
                siteCounts.set(siteName, (siteCounts.get(siteName) || 0) + 1);
            });

            if (siteCounts.size > 0) {
                elWallSiteStats.classList.remove('hidden');
                elWallSiteStats.innerHTML = Array.from(siteCounts.entries())
                    .map(
                        ([name, count]) => `
                            <span class="inline-flex items-center gap-1.5 px-2.5 py-1 border border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-medium text-[#0F172A] rounded-none">
                                <span class="text-slate-600">${escapeHtml(name)}</span>
                                <span class="px-1.5 py-0.5 bg-[#0F172A] text-white font-mono text-[10px]">${count}</span>
                            </span>
                        `
                    )
                    .join('');
            } else {
                elWallSiteStats.classList.add('hidden');
            }
        }

        // Apply live wall search filter
        const wq = wallSearchQuery.trim().toLowerCase();
        const filteredSigned = wq
            ? allSigned.filter((p) => {
                  const matchName = (p.full_name || '').toLowerCase().includes(wq);
                  const matchSite = (p.department || '').toLowerCase().includes(wq);
                  const matchMsg = (p.message || '').toLowerCase().includes(wq);
                  return matchName || matchSite || matchMsg;
              })
            : allSigned;

        if (filteredSigned.length === 0) {
            elWallEmpty.classList.remove('hidden');
            elWallGrid.innerHTML = '';
            elWallLoadMoreWrap.classList.add('hidden');
            refreshIcons();
            return;
        }

        elWallEmpty.classList.add('hidden');

        // Cap active DOM entries to wallLimit (default 40)
        const visibleList = filteredSigned.slice(0, wallLimit);

        elWallGrid.innerHTML = visibleList
            .map((p, idx) => {
                const isNew = newlySignedIds.has(p.id);
                const deptText = p.department ? escapeHtml(p.department) : '-';
                const seqNumber = String(filteredSigned.length - idx).padStart(3, '0');
                const quoteHtml = p.message
                    ? `<p class="mt-2 text-xs italic text-slate-600 leading-relaxed">"${escapeHtml(p.message)}"</p>`
                    : '';

                return `
                    <article class="wall-entry flex flex-col ${isNew ? 'wall-card-new' : ''}">
                        <div class="h-28 pb-2 flex items-end justify-center">
                            <img
                                src="${escapeHtml(p.signature_url)}"
                                alt="Tanda tangan ${escapeHtml(p.full_name)}"
                                loading="lazy"
                                class="max-h-full max-w-full object-contain"
                            >
                        </div>
                        <div class="wall-entry-line border-t border-[#CBD5E1] pt-2.5">
                            <div class="flex items-baseline justify-between gap-2">
                                <h4 class="font-editorial text-base font-semibold text-[#0F172A] truncate" title="${escapeHtml(p.full_name)}">
                                    ${escapeHtml(p.full_name)}
                                </h4>
                                <span class="text-[11px] font-mono text-slate-400 shrink-0">#${seqNumber}</span>
                            </div>
                            <p class="text-xs text-slate-500 mt-0.5 truncate" title="${deptText}">
                                ${deptText} &middot; ${formatShortTime(p.signed_at)}
                            </p>
                            ${quoteHtml}
                        </div>
                    </article>
                `;
            })
            .join('');

        newlySignedIds.clear();

        if (filteredSigned.length > wallLimit) {
            elWallLoadMoreWrap.classList.remove('hidden');
            elBtnWallLoadMore.querySelector('span').textContent =
                `Muat Lebih Banyak (${filteredSigned.length - wallLimit} tersisa)`;
        } else {
            elWallLoadMoreWrap.classList.add('hidden');
        }

        refreshIcons();
    }

    // Realtime Subscription for INSERT & UPDATE
    function setRealtimeBadge(status) {
        if (status === 'SUBSCRIBED') {
            elRealtimeDot.className = 'w-2 h-2 bg-emerald-600 inline-block';
            elRealtimeLabel.textContent = 'Realtime Aktif';
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            elRealtimeDot.className = 'w-2 h-2 bg-red-600 inline-block';
            elRealtimeLabel.textContent = 'Koneksi Terputus';
        } else {
            elRealtimeDot.className = 'w-2 h-2 bg-amber-500 inline-block';
            elRealtimeLabel.textContent = 'Menghubungkan...';
        }
    }

    function subscribeRealtime() {
        if (!supabaseClient) return;

        if (realtimeChannel) {
            supabaseClient.removeChannel(realtimeChannel);
            realtimeChannel = null;
        }

        realtimeChannel = supabaseClient
            .channel('admin-participants-wall')
            .on(
                'postgres_changes',
                { event: '*', schema: 'public', table: 'participants' },
                (payload) => {
                    const { eventType, new: newRow, old: oldRow } = payload;

                    if (eventType === 'INSERT' && newRow) {
                        const idx = participants.findIndex((p) => p.id === newRow.id);
                        if (idx === -1) {
                            participants.push(newRow);
                        } else {
                            participants[idx] = newRow;
                        }
                        if (newRow.has_signed) {
                            newlySignedIds.add(newRow.id);
                        }
                    } else if (eventType === 'UPDATE' && newRow) {
                        const idx = participants.findIndex((p) => p.id === newRow.id);
                        const wasSigned = idx !== -1 ? participants[idx].has_signed : false;
                        if (idx === -1) {
                            participants.push(newRow);
                        } else {
                            participants[idx] = newRow;
                        }
                        if (!wasSigned && newRow.has_signed) {
                            newlySignedIds.add(newRow.id);
                        }
                    } else if (eventType === 'DELETE' && oldRow) {
                        participants = participants.filter((p) => p.id !== oldRow.id);
                    }

                    renderWall();
                    renderTable();
                }
            )
            .subscribe((status) => {
                setRealtimeBadge(status);
            });
    }

    // Fullscreen Mode Toggle
    function enterFullscreen() {
        document.body.classList.add('wall-fullscreen');
        elBtnFullscreen.classList.add('hidden');
        elBtnExitFullscreen.classList.remove('hidden');

        if (document.documentElement.requestFullscreen) {
            document.documentElement.requestFullscreen().catch(() => {
                // CSS fullscreen fallback already active
            });
        }
    }

    function exitFullscreen() {
        document.body.classList.remove('wall-fullscreen');
        elBtnExitFullscreen.classList.add('hidden');
        elBtnFullscreen.classList.remove('hidden');

        if (document.fullscreenElement && document.exitFullscreen) {
            document.exitFullscreen().catch(() => {});
        }
    }

    document.addEventListener('fullscreenchange', () => {
        if (!document.fullscreenElement && document.body.classList.contains('wall-fullscreen')) {
            document.body.classList.remove('wall-fullscreen');
            elBtnExitFullscreen.classList.add('hidden');
            elBtnFullscreen.classList.remove('hidden');
        }
    });

    // =========================================================================
    // MODE 2: Monitoring Table & Excel Import/Export
    // =========================================================================

    function getFilteredParticipants() {
        const q = searchQuery.trim().toLowerCase();
        return participants.filter((p) => {
            if (filterStatus === 'signed' && !p.has_signed) return false;
            if (filterStatus === 'unsigned' && p.has_signed) return false;

            if (q) {
                const matchId = (p.identifier || '').toLowerCase().includes(q);
                const matchName = (p.full_name || '').toLowerCase().includes(q);
                const matchDept = (p.department || '').toLowerCase().includes(q);
                return matchId || matchName || matchDept;
            }
            return true;
        });
    }

    function renderTable() {
        const totalAll = participants.length;
        const signedAll = participants.filter((p) => p.has_signed).length;
        if (elStatTotalParticipants) elStatTotalParticipants.textContent = String(totalAll);
        if (elStatSignedParticipants) elStatSignedParticipants.textContent = String(signedAll);
        if (elStatUnsignedParticipants) elStatUnsignedParticipants.textContent = String(totalAll - signedAll);

        const filtered = getFilteredParticipants();
        const total = filtered.length;
        const totalPages = Math.max(1, Math.ceil(total / pageSize));
        if (currentPage > totalPages) currentPage = totalPages;

        const startIdx = (currentPage - 1) * pageSize;
        const pageRows = filtered.slice(startIdx, startIdx + pageSize);

        if (pageRows.length === 0) {
            elTableBody.innerHTML = `
                <tr>
                    <td colspan="6" class="py-10 text-center text-slate-500">
                        Tidak ada data peserta yang sesuai.
                    </td>
                </tr>
            `;
        } else {
            elTableBody.innerHTML = pageRows
                .map((p) => {
                    const statusBadge = p.has_signed
                        ? `<span class="inline-flex items-center gap-1 px-2 py-0.5 bg-[#0F172A] text-white text-[11px] font-medium rounded-none">Sudah</span>`
                        : `<span class="inline-flex items-center gap-1 px-2 py-0.5 border border-[#E2E8F0] bg-[#F8FAFC] text-slate-600 text-[11px] font-medium rounded-none">Belum</span>`;

                    const resetBtn = p.has_signed
                        ? `<button type="button" data-action="reset" data-id="${escapeHtml(p.id)}" data-name="${escapeHtml(p.full_name)}" class="px-2.5 py-1 border border-[#E2E8F0] bg-white hover:bg-red-50 hover:border-red-300 hover:text-red-700 text-[11px] font-medium inline-flex items-center gap-1 rounded-none">
                               <i data-lucide="rotate-ccw" class="w-3 h-3"></i>
                               <span>Reset</span>
                           </button>`
                        : `<span class="text-slate-300 text-[11px]">-</span>`;

                    const msgPreview = p.message
                        ? `<span class="italic text-slate-600">"${escapeHtml(p.message)}"</span>`
                        : `<span class="text-slate-300">-</span>`;

                    return `
                        <tr class="hover:bg-[#F8FAFC]">
                            <td class="py-3 px-4 font-medium text-[#0F172A]">${escapeHtml(p.full_name)}</td>
                            <td class="py-3 px-4 text-slate-600">${escapeHtml(p.department || '-')}</td>
                            <td class="py-3 px-4 max-w-xs truncate" title="${escapeHtml(p.message || '')}">${msgPreview}</td>
                            <td class="py-3 px-4">${statusBadge}</td>
                            <td class="py-3 px-4 text-slate-600">${p.has_signed ? formatDateTime(p.signed_at) : '-'}</td>
                            <td class="py-3 px-4 text-right">${resetBtn}</td>
                        </tr>
                    `;
                })
                .join('');
        }

        const showingStart = total === 0 ? 0 : startIdx + 1;
        const showingEnd = Math.min(startIdx + pageSize, total);
        elTableInfo.textContent = `Menampilkan ${showingStart} - ${showingEnd} dari ${total} peserta`;
        elTablePageIndicator.textContent = `Halaman ${currentPage} / ${totalPages}`;
        elBtnPrevPage.disabled = currentPage <= 1;
        elBtnNextPage.disabled = currentPage >= totalPages;

        refreshIcons();
    }

    // Reset Participant Signature
    async function handleResetParticipant(id, fullName) {
        const confirm = await window.Swal.fire({
            icon: 'warning',
            title: 'Reset Tanda Tangan?',
            text: `Status tanda tangan untuk "${fullName}" akan dihapus dan peserta dapat menandatangani ulang.`,
            showCancelButton: true,
            confirmButtonText: 'Ya, Reset',
            cancelButtonText: 'Batal',
            confirmButtonColor: '#0F172A'
        });

        if (!confirm.isConfirmed) return;

        const { error } = await supabaseClient
            .from('participants')
            .update({
                has_signed: false,
                signature_url: null,
                message: null,
                signed_at: null
            })
            .eq('id', id);

        if (error) {
            await window.Swal.fire({
                icon: 'error',
                title: 'Gagal Reset',
                text: error.message,
                confirmButtonColor: '#0F172A'
            });
            return;
        }

        // Update local state immediately (Realtime will also sync)
        const idx = participants.findIndex((p) => p.id === id);
        if (idx !== -1) {
            participants[idx].has_signed = false;
            participants[idx].signature_url = null;
            participants[idx].message = null;
            participants[idx].signed_at = null;
            renderWall();
            renderTable();
        }

        await window.Swal.fire({
            icon: 'success',
            title: 'Berhasil Direset',
            text: `Data tanda tangan "${fullName}" telah dikosongkan.`,
            confirmButtonColor: '#0F172A'
        });
    }

    // Import Sites from Excel / CSV via SheetJS (site column only)
    async function handleImportFile(file) {
        if (!file || !window.XLSX) return;

        try {
            const buffer = await file.arrayBuffer();
            const workbook = window.XLSX.read(buffer, { type: 'array' });
            const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
            const rawRows = window.XLSX.utils.sheet_to_json(firstSheet, { defval: '' });

            if (!rawRows || rawRows.length === 0) {
                await window.Swal.fire({
                    icon: 'warning',
                    title: 'File Kosong',
                    text: 'Tidak ditemukan baris data pada file yang dipilih.',
                    confirmButtonColor: '#0F172A'
                });
                return;
            }

            const seen = new Set();
            const prepared = [];

            for (const row of rawRows) {
                const normalized = {};
                Object.keys(row).forEach((k) => {
                    normalized[k.trim().toLowerCase()] = String(row[k]).trim();
                });

                const siteName =
                    normalized.site ||
                    normalized.nama_site ||
                    normalized.name ||
                    normalized.department ||
                    normalized.lokasi ||
                    '';

                if (siteName && !seen.has(siteName.toLowerCase())) {
                    seen.add(siteName.toLowerCase());
                    prepared.push({ name: siteName });
                }
            }

            if (prepared.length === 0) {
                await window.Swal.fire({
                    icon: 'error',
                    title: 'Format Kolom Tidak Valid',
                    text: 'Pastikan file Excel memiliki kolom "site" berisi daftar nama site.',
                    confirmButtonColor: '#0F172A'
                });
                return;
            }

            window.Swal.fire({
                title: 'Mengimpor Daftar Site...',
                text: `Menyimpan ${prepared.length} site ke database.`,
                allowOutsideClick: false,
                didOpen: () => {
                    window.Swal.showLoading();
                }
            });

            for (let i = 0; i < prepared.length; i += IMPORT_BATCH_SIZE) {
                const batch = prepared.slice(i, i + IMPORT_BATCH_SIZE);
                const { error } = await supabaseClient
                    .from('sites')
                    .upsert(batch, { onConflict: 'name' });

                if (error) {
                    throw new Error(error.message);
                }
            }

            await loadAllSites();

            await window.Swal.fire({
                icon: 'success',
                title: 'Impor Site Selesai',
                text: `${prepared.length} site berhasil diimpor / diperbarui. Peserta kini dapat memilih site tersebut saat login.`,
                confirmButtonColor: '#0F172A'
            });
        } catch (err) {
            await window.Swal.fire({
                icon: 'error',
                title: 'Impor Gagal',
                text: err.message || 'Terjadi kesalahan saat membaca atau menyimpan file.',
                confirmButtonColor: '#0F172A'
            });
        } finally {
            elImportFileInput.value = '';
        }
    }

    // Download Excel Template (Site only, 3 sample rows)
    function handleDownloadTemplate() {
        if (!window.XLSX) return;
        const sampleRows = [
            { site: 'Site Jakarta' },
            { site: 'Site Surabaya' },
            { site: 'Site Bandung' }
        ];

        const ws = window.XLSX.utils.json_to_sheet(sampleRows);
        const wb = window.XLSX.utils.book_new();
        window.XLSX.utils.book_append_sheet(wb, ws, 'Daftar Site');
        window.XLSX.writeFile(wb, 'template-site.xlsx');
    }

    // Export Attendance Report (.xlsx)
    function handleExportAttendanceReport() {
        if (!window.XLSX || participants.length === 0) {
            window.Swal.fire({
                icon: 'info',
                title: 'Data Kosong',
                text: 'Belum ada data peserta untuk diekspor.',
                confirmButtonColor: '#0F172A'
            });
            return;
        }

        const rows = participants.map((p, idx) => ({
            No: idx + 1,
            Identifier: p.identifier,
            'Nama Lengkap': p.full_name,
            'Site / Unit': p.department || '-',
            'Kata-Kata / Pesan': p.message || '-',
            Status: p.has_signed ? 'Sudah Tanda Tangan' : 'Belum Tanda Tangan',
            'Waktu Tanda Tangan': p.has_signed ? formatDateTime(p.signed_at) : '-',
            'URL Tanda Tangan': p.signature_url || '-'
        }));

        const ws = window.XLSX.utils.json_to_sheet(rows);
        const wb = window.XLSX.utils.book_new();
        window.XLSX.utils.book_append_sheet(wb, ws, 'Laporan Kehadiran');
        window.XLSX.writeFile(wb, `laporan-kehadiran-${Date.now()}.xlsx`);
    }

    // =========================================================================
    // Authentication & Event Bindings
    // =========================================================================

    function showLoginError(msg) {
        elLoginErrorText.textContent = msg;
        elLoginError.classList.remove('hidden');
    }

    function hideLoginError() {
        elLoginError.classList.add('hidden');
        elLoginErrorText.textContent = '';
    }

    async function enterDashboard(session) {
        elAdminUserEmail.textContent = session?.user?.email || 'Admin';
        showView('dashboard');
        switchTab('wall');
        await Promise.all([loadAllSites(), loadAllParticipants()]);
        subscribeRealtime();
    }

    elLoginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        hideLoginError();

        if (!supabaseClient) {
            showLoginError('Konfigurasi Supabase belum diatur.');
            return;
        }

        const email = elAdminEmailInput.value.trim();
        const password = elAdminPasswordInput.value;

        if (!email || !password) {
            showLoginError('Email dan kata sandi wajib diisi.');
            return;
        }

        elBtnAdminLogin.disabled = true;
        elBtnAdminLogin.innerHTML = `
            <i data-lucide="loader-2" class="w-4 h-4 animate-spin-fast"></i>
            <span>Memproses...</span>
        `;
        refreshIcons();

        try {
            const { data, error } = await supabaseClient.auth.signInWithPassword({
                email,
                password
            });

            if (error) {
                showLoginError(error.message || 'Email atau kata sandi salah.');
                return;
            }

            if (data?.session) {
                await enterDashboard(data.session);
            }
        } catch (err) {
            showLoginError(err.message || 'Gagal masuk ke dashboard.');
        } finally {
            elBtnAdminLogin.disabled = false;
            elBtnAdminLogin.innerHTML = `
                <i data-lucide="log-in" class="w-4 h-4"></i>
                <span>Masuk ke Dashboard</span>
            `;
            refreshIcons();
        }
    });

    elBtnAdminLogout.addEventListener('click', async () => {
        if (realtimeChannel && supabaseClient) {
            supabaseClient.removeChannel(realtimeChannel);
            realtimeChannel = null;
        }
        if (supabaseClient) {
            await supabaseClient.auth.signOut();
        }
        participants = [];
        elAdminPasswordInput.value = '';
        showView('login');
    });

    // Tab switching
    elTabWall.addEventListener('click', () => switchTab('wall'));
    elTabTable.addEventListener('click', () => {
        switchTab('table');
        loadAllSites();
        loadAllParticipants();
    });

    // Wall controls
    elBtnWallLoadMore.addEventListener('click', () => {
        wallLimit += WALL_PAGE_SIZE;
        renderWall();
    });
    if (elWallSearch) {
        elWallSearch.addEventListener('input', (e) => {
            wallSearchQuery = e.target.value;
            renderWall();
        });
    }
    elBtnFullscreen.addEventListener('click', enterFullscreen);
    elBtnExitFullscreen.addEventListener('click', exitFullscreen);

    // Table controls
    elTableSearch.addEventListener('input', (e) => {
        searchQuery = e.target.value;
        currentPage = 1;
        renderTable();
    });

    elTableFilterStatus.addEventListener('change', (e) => {
        filterStatus = e.target.value;
        currentPage = 1;
        renderTable();
    });

    elTablePageSize.addEventListener('change', (e) => {
        pageSize = parseInt(e.target.value, 10) || 25;
        currentPage = 1;
        renderTable();
    });

    elBtnPrevPage.addEventListener('click', () => {
        if (currentPage > 1) {
            currentPage -= 1;
            renderTable();
        }
    });

    elBtnNextPage.addEventListener('click', () => {
        currentPage += 1;
        renderTable();
    });

    elBtnRefreshData.addEventListener('click', () => {
        loadAllSites();
        loadAllParticipants();
    });

    // Event delegation for Reset buttons
    elTableBody.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-action="reset"]');
        if (!btn) return;
        const id = btn.getAttribute('data-id');
        const name = btn.getAttribute('data-name');
        if (id) {
            handleResetParticipant(id, name);
        }
    });

    // Excel Import & Export
    elBtnImportExcel.addEventListener('click', () => elImportFileInput.click());
    elBtnDownloadTemplate.addEventListener('click', handleDownloadTemplate);
    elImportFileInput.addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (file) handleImportFile(file);
    });
    elBtnExportReport.addEventListener('click', handleExportAttendanceReport);

    // Bootstrap Admin Auth Guard
    async function bootstrap() {
        refreshIcons();

        if (!isSupabaseConfigured || !supabaseClient) {
            elConfigWarning.classList.remove('hidden');
            showView('login');
            return;
        }

        const { data } = await supabaseClient.auth.getSession();
        if (data?.session) {
            await enterDashboard(data.session);
        } else {
            showView('login');
        }

        // Listen to auth changes (e.g. token expiration)
        supabaseClient.auth.onAuthStateChange((event, session) => {
            if (event === 'SIGNED_OUT' || !session) {
                if (realtimeChannel) {
                    supabaseClient.removeChannel(realtimeChannel);
                    realtimeChannel = null;
                }
                showView('login');
            }
        });
    }

    document.addEventListener('DOMContentLoaded', bootstrap);
})();
