/**
 * Admin Dashboard Logic
 * - Supabase Auth Guard (Email & Password)
 * - Mode 1: Live Signature Wall (Realtime UPDATE/INSERT, max 40 active DOM cards + Load More, Fullscreen)
 * - Mode 2: Monitoring & Participant Management Table (Search, Filter, Pagination 25/50/100, SheetJS Import/Export, Reset)
 */

(function () {
    'use strict';

    const PIAGAM_SLOTS_PER_PAGE = 36;
    const PIAGAM_HALF_SLOTS = 18;
    const IMPORT_BATCH_SIZE = 100;
    const AUTOSLIDE_INTERVAL_MS = 12000;
    const SPOTLIGHT_AUTOCLOSE_MS = 4500;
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

    // DOM Elements - Wall (Pakta Integritas Piagam)
    const elWallProgressText = document.getElementById('wall-progress-text');
    const elWallProgressPercent = document.getElementById('wall-progress-percent');
    const elWallProgressBar = document.getElementById('wall-progress-bar');
    const elBtnWallSiteSummary = document.getElementById('btn-wall-site-summary');
    const elWallSiteSummaryText = document.getElementById('wall-site-summary-text');
    const elWallSearch = document.getElementById('wall-search');
    const elPiagamCaptureArea = document.getElementById('piagam-capture-area');
    const elPiagamGridLeft = document.getElementById('piagam-grid-left');
    const elPiagamGridRight = document.getElementById('piagam-grid-right');
    const elBtnWallPrev = document.getElementById('btn-wall-prev');
    const elBtnWallNext = document.getElementById('btn-wall-next');
    const elWallPageIndicator = document.getElementById('wall-page-indicator');
    const elBtnWallAutoSlide = document.getElementById('btn-wall-autoslide');
    const elBtnExportPdf = document.getElementById('btn-export-pdf');
    const elBtnFullscreen = document.getElementById('btn-fullscreen');
    const elBtnExitFullscreen = document.getElementById('btn-exit-fullscreen');

    // DOM Elements - Spotlight Pop-Up Modal
    const elSpotlightModal = document.getElementById('wall-spotlight-modal');
    const elBtnCloseSpotlight = document.getElementById('btn-close-spotlight');
    const elModalSpotlightBadge = document.getElementById('modal-spotlight-badge');
    const elModalSpotlightImg = document.getElementById('modal-spotlight-img');
    const elModalSpotlightName = document.getElementById('modal-spotlight-name');
    const elModalSpotlightMeta = document.getElementById('modal-spotlight-meta');
    const elModalSpotlightMessage = document.getElementById('modal-spotlight-message');

    // DOM Elements - Table & Excel
    const elStatTotalParticipants = document.getElementById('stat-total-participants');
    const elStatSignedParticipants = document.getElementById('stat-signed-participants');
    const elStatUnsignedParticipants = document.getElementById('stat-unsigned-participants');
    const elStatTotalSites = document.getElementById('stat-total-sites');
    const elAdminSitesWrap = document.getElementById('admin-sites-wrap');
    const elAdminSitesCountLabel = document.getElementById('admin-sites-count-label');
    const elBtnToggleSitesList = document.getElementById('btn-toggle-sites-list');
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
    let wallPage = 1;
    let autoSlideTimer = null;
    let spotlightTimer = null;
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
                if (elAdminSitesCountLabel) {
                    elAdminSitesCountLabel.textContent = `Daftar Site Terdaftar (${sites.length} Site)`;
                }
                elAdminSitesList.innerHTML = sites
                    .map(
                        (s) =>
                            `<span class="px-2 py-0.5 border border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-medium text-[#0F172A] rounded-none">${escapeHtml(s.name)}</span>`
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

    function openSpotlightModal(participant, isNewArrival = false) {
        if (!elSpotlightModal || !participant) return;

        if (spotlightTimer) {
            clearTimeout(spotlightTimer);
            spotlightTimer = null;
        }

        elModalSpotlightBadge.textContent = isNewArrival ? 'Tanda Tangan Baru Masuk' : 'Detail Tanda Tangan';
        elModalSpotlightImg.src = participant.signature_url || '';
        elModalSpotlightName.textContent = participant.full_name || '-';
        elModalSpotlightMeta.textContent = `${participant.department || '-'} · ${formatDateTime(participant.signed_at)}`;

        if (participant.message) {
            elModalSpotlightMessage.textContent = `"${participant.message}"`;
            elModalSpotlightMessage.classList.remove('hidden');
        } else {
            elModalSpotlightMessage.classList.add('hidden');
            elModalSpotlightMessage.textContent = '';
        }

        elSpotlightModal.classList.remove('hidden');
        refreshIcons();

        if (isNewArrival) {
            spotlightTimer = setTimeout(() => {
                closeSpotlightModal();
            }, SPOTLIGHT_AUTOCLOSE_MS);
        }
    }

    function closeSpotlightModal() {
        if (spotlightTimer) {
            clearTimeout(spotlightTimer);
            spotlightTimer = null;
        }
        if (elSpotlightModal) {
            elSpotlightModal.classList.add('hidden');
        }
    }

    function renderPiagamSlot(participant, isNew) {
        if (!participant) {
            return `
                <div class="piagam-slot flex flex-col justify-end h-20 sm:h-24 px-1">
                    <div class="h-12 sm:h-14 flex items-end justify-center"></div>
                    <div class="border-t border-slate-400 pt-1 text-center">
                        <p class="text-[8px] sm:text-[9px] text-slate-400 truncate">( Nama Lengkap / Site )</p>
                    </div>
                </div>
            `;
        }

        const siteLabel = participant.department || '-';
        return `
            <div
                data-participant-id="${escapeHtml(participant.id)}"
                class="piagam-slot piagam-slot-signed flex flex-col justify-end h-20 sm:h-24 px-1 ${isNew ? 'wall-card-new' : ''}"
                title="${escapeHtml(participant.full_name)} - ${escapeHtml(siteLabel)}"
            >
                <div class="h-12 sm:h-14 flex items-end justify-center pb-0.5">
                    <img
                        src="${escapeHtml(participant.signature_url)}"
                        alt="Tanda tangan ${escapeHtml(participant.full_name)}"
                        crossorigin="anonymous"
                        loading="lazy"
                        class="max-h-full max-w-full object-contain"
                    >
                </div>
                <div class="border-t border-[#0B2545] pt-1 text-center">
                    <p class="text-[9px] sm:text-[10px] font-bold text-[#0B2545] truncate leading-tight">
                        ${escapeHtml(participant.full_name)}
                    </p>
                    <p class="text-[8px] text-slate-500 truncate leading-tight">
                        ${escapeHtml(siteLabel)}
                    </p>
                </div>
            </div>
        `;
    }

    function renderWall() {
        const totalCount = participants.length;
        // Chronological order so signatures fill slot 1..36 left-to-right naturally
        const allSigned = participants
            .filter((p) => p.has_signed && p.signature_url)
            .sort((a, b) => new Date(a.signed_at || 0) - new Date(b.signed_at || 0));

        const signedCount = allSigned.length;
        const percent = totalCount > 0 ? Math.round((signedCount / totalCount) * 100) : 0;

        elWallProgressText.textContent = `${signedCount} / ${totalCount} Peserta Telah Bertanda Tangan`;
        elWallProgressPercent.textContent = `${percent}%`;
        elWallProgressBar.style.width = `${percent}%`;

        // Compact Site Summary button (prevents 500+ chips from pushing Piagam off-screen)
        if (elBtnWallSiteSummary && elWallSiteSummaryText) {
            const activeSiteSet = new Set(allSigned.map((p) => p.department).filter(Boolean));
            const totalSitesCount = Math.max(sites.length, activeSiteSet.size);
            if (totalSitesCount > 0) {
                elBtnWallSiteSummary.classList.remove('hidden');
                elWallSiteSummaryText.textContent = `${activeSiteSet.size} / ${totalSitesCount} Site Aktif`;
            } else {
                elBtnWallSiteSummary.classList.add('hidden');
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

        const totalWallPages = Math.max(1, Math.ceil(filteredSigned.length / PIAGAM_SLOTS_PER_PAGE));
        if (wallPage > totalWallPages) wallPage = totalWallPages;

        elWallPageIndicator.textContent = `Hal ${wallPage} / ${totalWallPages}`;
        elBtnWallPrev.disabled = wallPage <= 1;
        elBtnWallNext.disabled = wallPage >= totalWallPages;

        const startIdx = (wallPage - 1) * PIAGAM_SLOTS_PER_PAGE;
        const pageItems = filteredSigned.slice(startIdx, startIdx + PIAGAM_SLOTS_PER_PAGE);

        // Build 18 left slots + 18 right slots
        let leftHtml = '';
        for (let i = 0; i < PIAGAM_HALF_SLOTS; i++) {
            const p = pageItems[i] || null;
            leftHtml += renderPiagamSlot(p, p ? newlySignedIds.has(p.id) : false);
        }

        let rightHtml = '';
        for (let i = PIAGAM_HALF_SLOTS; i < PIAGAM_SLOTS_PER_PAGE; i++) {
            const p = pageItems[i] || null;
            rightHtml += renderPiagamSlot(p, p ? newlySignedIds.has(p.id) : false);
        }

        elPiagamGridLeft.innerHTML = leftHtml;
        elPiagamGridRight.innerHTML = rightHtml;

        newlySignedIds.clear();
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
                    let newlyArrivedRow = null;

                    if (eventType === 'INSERT' && newRow) {
                        const idx = participants.findIndex((p) => p.id === newRow.id);
                        if (idx === -1) {
                            participants.push(newRow);
                        } else {
                            participants[idx] = newRow;
                        }
                        if (newRow.has_signed) {
                            newlySignedIds.add(newRow.id);
                            newlyArrivedRow = newRow;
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
                            newlyArrivedRow = newRow;
                        }
                    } else if (eventType === 'DELETE' && oldRow) {
                        participants = participants.filter((p) => p.id !== oldRow.id);
                    }

                    if (newlyArrivedRow) {
                        const signedCountNow = participants.filter((p) => p.has_signed && p.signature_url).length;
                        wallPage = Math.max(1, Math.ceil(signedCountNow / PIAGAM_SLOTS_PER_PAGE));
                        openSpotlightModal(newlyArrivedRow, true);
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

    // Export Piagam & Signatures to PDF using Browser Native Print Engine (1:1 exact web layout)
    async function handleExportPiagamPdf() {
        if (!elPiagamCaptureArea) return;

        const allSigned = participants
            .filter((p) => p.has_signed && p.signature_url)
            .sort((a, b) => new Date(a.signed_at || 0) - new Date(b.signed_at || 0));

        const totalPages = Math.max(1, Math.ceil(allSigned.length / PIAGAM_SLOTS_PER_PAGE));
        const previousPage = wallPage;
        const previousSearch = wallSearchQuery;

        if (wallSearchQuery) {
            wallSearchQuery = '';
            if (elWallSearch) elWallSearch.value = '';
        }

        // If only 1 page, print directly; if multiple pages, clone extra pages for printing
        const extraClones = [];
        const parentContainer = elPiagamCaptureArea.parentElement;

        try {
            if (totalPages > 1 && parentContainer) {
                for (let page = 2; page <= totalPages; page++) {
                    wallPage = page;
                    renderWall();
                    const clone = elPiagamCaptureArea.cloneNode(true);
                    clone.removeAttribute('id');
                    clone.classList.add('mt-6');
                    parentContainer.appendChild(clone);
                    extraClones.push(clone);
                }
                wallPage = 1;
                renderWall();
            }

            // Wait for all images in all pages to finish loading before opening print dialog
            const allImgs = Array.from(parentContainer.querySelectorAll('.piagam-outer img')).filter(
                (img) => !img.classList.contains('hidden')
            );
            await Promise.all(
                allImgs.map((img) => {
                    if (img.complete) return Promise.resolve();
                    return new Promise((resolve) => {
                        img.onload = resolve;
                        img.onerror = resolve;
                        setTimeout(resolve, 3000);
                    });
                })
            );

            window.print();
        } finally {
            extraClones.forEach((c) => c.remove());
            wallPage = previousPage;
            wallSearchQuery = previousSearch;
            if (elWallSearch) elWallSearch.value = previousSearch;
            renderWall();
        }
    }

    // Open Active Sites Breakdown Modal
    function showActiveSitesModal() {
        const siteCounts = new Map();
        participants
            .filter((p) => p.has_signed)
            .forEach((p) => {
                const name = p.department || 'Lainnya';
                siteCounts.set(name, (siteCounts.get(name) || 0) + 1);
            });

        const sorted = Array.from(siteCounts.entries()).sort((a, b) => b[1] - a[1]);

        if (sorted.length === 0) {
            window.Swal.fire({
                icon: 'info',
                title: 'Ringkasan Site',
                text: `Total ${sites.length} Site terdaftar. Belum ada peserta yang menandatangani.`,
                confirmButtonColor: '#0F172A'
            });
            return;
        }

        const listHtml = sorted
            .map(
                ([name, count]) => `
                    <div class="flex items-center justify-between py-2 px-3 border-b border-[#E2E8F0] text-xs text-left">
                        <span class="font-medium text-[#0F172A]">${escapeHtml(name)}</span>
                        <span class="px-2 py-0.5 bg-[#0B2545] text-white font-mono text-[11px]">${count}</span>
                    </div>
                `
            )
            .join('');

        window.Swal.fire({
            title: `Site Aktif (${sorted.length} / ${Math.max(sites.length, sorted.length)})`,
            html: `<div class="max-h-80 overflow-y-auto border border-[#E2E8F0] bg-white">${listHtml}</div>`,
            confirmButtonText: 'Tutup',
            confirmButtonColor: '#0F172A'
        });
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

    // Wall controls (Piagam pagination, search, auto-slide, spotlight modal)
    if (elBtnWallPrev) {
        elBtnWallPrev.addEventListener('click', () => {
            if (wallPage > 1) {
                wallPage -= 1;
                renderWall();
            }
        });
    }

    if (elBtnWallNext) {
        elBtnWallNext.addEventListener('click', () => {
            wallPage += 1;
            renderWall();
        });
    }

    if (elBtnWallAutoSlide) {
        elBtnWallAutoSlide.addEventListener('click', () => {
            if (autoSlideTimer) {
                clearInterval(autoSlideTimer);
                autoSlideTimer = null;
                elBtnWallAutoSlide.classList.remove('bg-[#0B2545]', 'text-white', 'border-[#0B2545]');
                elBtnWallAutoSlide.classList.add('bg-white', 'text-[#0F172A]', 'border-[#E2E8F0]');
                elBtnWallAutoSlide.innerHTML = `<i data-lucide="play" class="w-3.5 h-3.5"></i><span>Auto-Slide</span>`;
            } else {
                autoSlideTimer = setInterval(() => {
                    const signedCount = participants.filter((p) => p.has_signed && p.signature_url).length;
                    const totalPages = Math.max(1, Math.ceil(signedCount / PIAGAM_SLOTS_PER_PAGE));
                    wallPage = wallPage >= totalPages ? 1 : wallPage + 1;
                    renderWall();
                }, AUTOSLIDE_INTERVAL_MS);
                elBtnWallAutoSlide.classList.remove('bg-white', 'text-[#0F172A]', 'border-[#E2E8F0]');
                elBtnWallAutoSlide.classList.add('bg-[#0B2545]', 'text-white', 'border-[#0B2545]');
                elBtnWallAutoSlide.innerHTML = `<i data-lucide="pause" class="w-3.5 h-3.5"></i><span>Auto-Slide Aktif</span>`;
            }
            refreshIcons();
        });
    }

    if (elWallSearch) {
        elWallSearch.addEventListener('input', (e) => {
            wallSearchQuery = e.target.value;
            wallPage = 1;
            renderWall();
        });
    }

    // Click any signed slot on Piagam to view Spotlight detail
    function handlePiagamSlotClick(e) {
        const slot = e.target.closest('[data-participant-id]');
        if (!slot) return;
        const pid = slot.getAttribute('data-participant-id');
        const found = participants.find((p) => p.id === pid);
        if (found) {
            openSpotlightModal(found, false);
        }
    }

    if (elPiagamGridLeft) elPiagamGridLeft.addEventListener('click', handlePiagamSlotClick);
    if (elPiagamGridRight) elPiagamGridRight.addEventListener('click', handlePiagamSlotClick);
    if (elBtnCloseSpotlight) elBtnCloseSpotlight.addEventListener('click', closeSpotlightModal);
    if (elSpotlightModal) {
        elSpotlightModal.addEventListener('click', (e) => {
            if (e.target === elSpotlightModal) closeSpotlightModal();
        });
    }

    if (elBtnExportPdf) {
        elBtnExportPdf.addEventListener('click', handleExportPiagamPdf);
    }

    if (elBtnWallSiteSummary) {
        elBtnWallSiteSummary.addEventListener('click', showActiveSitesModal);
    }

    if (elBtnToggleSitesList && elAdminSitesList) {
        elBtnToggleSitesList.addEventListener('click', () => {
            const isHidden = elAdminSitesList.classList.contains('hidden');
            if (isHidden) {
                elAdminSitesList.classList.remove('hidden');
                elBtnToggleSitesList.textContent = 'Sembunyikan Daftar';
            } else {
                elAdminSitesList.classList.add('hidden');
                elBtnToggleSitesList.textContent = 'Tampilkan Daftar';
            }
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
