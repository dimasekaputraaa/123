/**
 * Participant Page Logic (Mobile-first)
 * - No Supabase Realtime connection (saves WebSocket quota for 500+ concurrent users)
 * - Loads Site options from public.sites; user selects Site & enters Full Name
 * - Supports URL/QR auto-login (?u=<identifier>&k=<access_code>)
 * - Persists temporary session in sessionStorage
 * - SignaturePad 2:1 aspect ratio, exported at 600x300 transparent PNG (#09090B ink)
 * - Burst protection: button lock + spinner + max 3 retries with random backoff (1000-3000ms)
 */

(function () {
    'use strict';

    const SESSION_KEY = 'dsw_participant_session';
    const MAX_RETRIES = 3;
    const BACKOFF_MIN_MS = 1000;
    const BACKOFF_MAX_MS = 3000;
    const EXPORT_WIDTH = 600;
    const EXPORT_HEIGHT = 300;

    const { supabaseClient, isSupabaseConfigured } = window.APP_CONFIG || {};

    // DOM Elements
    const elConfigWarning = document.getElementById('config-warning');
    const elLoading = document.getElementById('loading-section');
    const elLoginSection = document.getElementById('login-section');
    const elSignatureSection = document.getElementById('signature-section');
    const elConfirmedSection = document.getElementById('confirmed-section');
    const elSessionBadge = document.getElementById('session-badge');

    const elLoginForm = document.getElementById('login-form');
    const elSiteCombobox = document.getElementById('site-combobox');
    const elInputSiteSearch = document.getElementById('input-site-search');
    const elInputSite = document.getElementById('input-site');
    const elBtnToggleSiteList = document.getElementById('btn-toggle-site-list');
    const elSiteDropdownList = document.getElementById('site-dropdown-list');
    const elInputFullName = document.getElementById('input-full-name');
    const elLoginError = document.getElementById('login-error');
    const elLoginErrorText = document.getElementById('login-error-text');
    const elBtnLogin = document.getElementById('btn-login');

    const elParticipantName = document.getElementById('participant-name');
    const elParticipantId = document.getElementById('participant-id');
    const elParticipantDept = document.getElementById('participant-dept');
    const elParticipantDeptWrap = document.getElementById('participant-dept-wrap');

    const elCanvas = document.getElementById('signature-canvas');
    const elCanvasPlaceholder = document.getElementById('canvas-placeholder');
    const elInputMessage = document.getElementById('input-message');
    const elMessageCharCount = document.getElementById('message-char-count');
    const elBtnClear = document.getElementById('btn-clear');
    const elBtnSubmit = document.getElementById('btn-submit');
    const elBtnLogout = document.getElementById('btn-logout');
    const elBtnLogoutConfirmed = document.getElementById('btn-logout-confirmed');
    const elRetryStatus = document.getElementById('retry-status');

    const elConfirmedName = document.getElementById('confirmed-name');
    const elConfirmedMeta = document.getElementById('confirmed-meta');
    const elConfirmedTime = document.getElementById('confirmed-time');
    const elConfirmedImage = document.getElementById('confirmed-image');
    const elConfirmedMessageWrap = document.getElementById('confirmed-message-wrap');
    const elConfirmedMessage = document.getElementById('confirmed-message');

    let signaturePad = null;
    let currentParticipant = null;
    let isSubmitting = false;
    let availableSites = [];

    function refreshIcons() {
        if (window.lucide) {
            window.lucide.createIcons();
        }
    }

    function showSection(sectionName) {
        elLoading.classList.add('hidden');
        elLoginSection.classList.add('hidden');
        elSignatureSection.classList.add('hidden');
        elConfirmedSection.classList.add('hidden');
        elSessionBadge.classList.add('hidden');

        if (sectionName === 'loading') {
            elLoading.classList.remove('hidden');
        } else if (sectionName === 'login') {
            elLoginSection.classList.remove('hidden');
        } else if (sectionName === 'signature') {
            elSignatureSection.classList.remove('hidden');
            elSessionBadge.classList.remove('hidden');
            resizeCanvas();
        } else if (sectionName === 'confirmed') {
            elConfirmedSection.classList.remove('hidden');
            elSessionBadge.classList.remove('hidden');
        }
        refreshIcons();
    }

    function showLoginError(message) {
        elLoginErrorText.textContent = message;
        elLoginError.classList.remove('hidden');
        refreshIcons();
    }

    function hideLoginError() {
        elLoginError.classList.add('hidden');
        elLoginErrorText.textContent = '';
    }

    function formatDateTime(isoString) {
        if (!isoString) return '-';
        try {
            return new Intl.DateTimeFormat('id-ID', {
                dateStyle: 'long',
                timeStyle: 'medium'
            }).format(new Date(isoString));
        } catch {
            return isoString;
        }
    }

    function saveSession(identifier, accessCode) {
        try {
            sessionStorage.setItem(SESSION_KEY, JSON.stringify({
                identifier,
                access_code: accessCode
            }));
        } catch {
            // Ignore storage quota errors
        }
    }

    function loadSession() {
        try {
            const raw = sessionStorage.getItem(SESSION_KEY);
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            if (parsed && parsed.identifier && parsed.access_code) {
                return parsed;
            }
            return null;
        } catch {
            return null;
        }
    }

    function clearSession() {
        try {
            sessionStorage.removeItem(SESSION_KEY);
        } catch {
            // Ignore
        }
        currentParticipant = null;
    }

    function renderSiteDropdown(filterText = '') {
        if (!elSiteDropdownList) return;
        const q = filterText.trim().toLowerCase();
        const filtered = q
            ? availableSites.filter((name) => name.toLowerCase().includes(q))
            : availableSites;

        elSiteDropdownList.innerHTML = '';

        if (availableSites.length === 0) {
            const li = document.createElement('li');
            li.className = 'px-3 py-2.5 text-xs text-slate-500';
            li.textContent = 'Belum ada daftar site yang diunggah admin';
            elSiteDropdownList.appendChild(li);
            return;
        }

        if (filtered.length === 0) {
            const li = document.createElement('li');
            li.className = 'px-3 py-2.5 text-xs text-slate-500';
            li.textContent = 'Site tidak ditemukan';
            elSiteDropdownList.appendChild(li);
            return;
        }

        filtered.forEach((siteName) => {
            const li = document.createElement('li');
            const isSelected = elInputSite.value === siteName;
            li.className = `px-3 py-2.5 text-sm cursor-pointer transition-colors ${
                isSelected ? 'bg-[#0F172A] text-white font-medium' : 'text-[#0F172A] hover:bg-[#F8FAFC]'
            }`;
            li.textContent = siteName;
            li.addEventListener('mousedown', (e) => {
                e.preventDefault();
                elInputSite.value = siteName;
                elInputSiteSearch.value = siteName;
                elSiteDropdownList.classList.add('hidden');
                hideLoginError();
                if (elInputFullName) elInputFullName.focus();
            });
            elSiteDropdownList.appendChild(li);
        });
    }

    // Load available sites for searchable combobox
    async function loadSitesDropdown() {
        if (!supabaseClient || !elInputSiteSearch) {
            if (elInputSiteSearch) {
                elInputSiteSearch.placeholder = 'Supabase belum dikonfigurasi';
            }
            return;
        }

        const { data, error } = await supabaseClient
            .from('sites')
            .select('name')
            .order('name', { ascending: true });

        if (error) {
            elInputSiteSearch.placeholder = 'Gagal memuat daftar site';
            return;
        }

        availableSites = (data || []).map((row) => row.name);
        if (availableSites.length === 0) {
            elInputSiteSearch.placeholder = 'Belum ada daftar site yang diunggah admin';
        } else {
            elInputSiteSearch.placeholder = 'Ketik untuk mencari atau pilih Site...';
        }
        renderSiteDropdown('');
    }

    function initSignaturePad() {
        if (!elCanvas || !window.SignaturePad) return;

        signaturePad = new window.SignaturePad(elCanvas, {
            minWidth: 1.5,
            maxWidth: 3.0,
            penColor: '#09090B',
            backgroundColor: 'rgba(0, 0, 0, 0)'
        });

        signaturePad.addEventListener('beginStroke', () => {
            elCanvasPlaceholder.classList.add('hidden');
        });

        window.addEventListener('resize', resizeCanvas);
    }

    function resizeCanvas() {
        if (!elCanvas || !signaturePad) return;
        const rect = elCanvas.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return;

        const data = signaturePad.toData();
        const ratio = Math.max(window.devicePixelRatio || 1, 1);

        elCanvas.width = Math.round(rect.width * ratio);
        elCanvas.height = Math.round(rect.height * ratio);
        const ctx = elCanvas.getContext('2d');
        ctx.scale(ratio, ratio);

        signaturePad.clear();
        if (data && data.length > 0) {
            signaturePad.fromData(data);
            elCanvasPlaceholder.classList.add('hidden');
        } else {
            elCanvasPlaceholder.classList.remove('hidden');
        }
    }

    function exportSignaturePngBlob() {
        return new Promise((resolve, reject) => {
            const offscreen = document.createElement('canvas');
            offscreen.width = EXPORT_WIDTH;
            offscreen.height = EXPORT_HEIGHT;
            const ctx = offscreen.getContext('2d');
            ctx.clearRect(0, 0, EXPORT_WIDTH, EXPORT_HEIGHT);
            ctx.drawImage(elCanvas, 0, 0, EXPORT_WIDTH, EXPORT_HEIGHT);

            offscreen.toBlob((blob) => {
                if (blob) {
                    resolve(blob);
                } else {
                    reject(new Error('Gagal mengonversi kanvas ke PNG.'));
                }
            }, 'image/png');
        });
    }

    async function loginOrRegisterParticipant(site, fullName) {
        if (!supabaseClient) {
            throw new Error('Koneksi Supabase belum dikonfigurasi.');
        }

        const { data, error } = await supabaseClient.rpc('login_or_register_participant', {
            p_site: site.trim(),
            p_full_name: fullName.trim()
        });

        if (error) {
            throw new Error(error.message || 'Gagal memproses pendaftaran peserta.');
        }

        return data;
    }

    async function verifyParticipant(identifier, accessCode) {
        if (!supabaseClient) {
            throw new Error('Koneksi Supabase belum dikonfigurasi.');
        }

        const { data, error } = await supabaseClient.rpc('verify_participant', {
            p_identifier: identifier.trim(),
            p_access_code: accessCode.trim()
        });

        if (error) {
            throw new Error(error.message || 'Gagal memverifikasi peserta.');
        }

        return data;
    }

    function renderParticipantView(data, accessCode) {
        const resolvedAccessCode = (accessCode || data.access_code || 'SITE-SELF').trim();
        currentParticipant = {
            identifier: data.identifier,
            access_code: resolvedAccessCode,
            full_name: data.full_name,
            department: data.department || '',
            has_signed: Boolean(data.has_signed),
            signature_url: data.signature_url || '',
            message: data.message || data.participant_message || '',
            signed_at: data.signed_at || null
        };

        saveSession(currentParticipant.identifier, currentParticipant.access_code);

        if (currentParticipant.has_signed) {
            elConfirmedName.textContent = currentParticipant.full_name;
            elConfirmedMeta.textContent = currentParticipant.department || currentParticipant.identifier;
            elConfirmedTime.textContent = formatDateTime(currentParticipant.signed_at);
            elConfirmedImage.src = currentParticipant.signature_url;
            if (currentParticipant.message) {
                elConfirmedMessage.textContent = `"${currentParticipant.message}"`;
                elConfirmedMessageWrap.classList.remove('hidden');
            } else {
                elConfirmedMessageWrap.classList.add('hidden');
            }
            showSection('confirmed');
        } else {
            elParticipantName.textContent = currentParticipant.full_name;
            elParticipantId.textContent = currentParticipant.identifier;
            if (currentParticipant.department) {
                elParticipantDept.textContent = currentParticipant.department;
                elParticipantDeptWrap.classList.remove('hidden');
            } else {
                elParticipantDeptWrap.classList.add('hidden');
            }
            if (elInputMessage) {
                elInputMessage.value = '';
                elMessageCharCount.textContent = '0 / 160';
            }
            showSection('signature');
            if (signaturePad) {
                signaturePad.clear();
                elCanvasPlaceholder.classList.remove('hidden');
            }
        }
    }

    function sleepRandomBackoff() {
        const delay = Math.floor(
            Math.random() * (BACKOFF_MAX_MS - BACKOFF_MIN_MS + 1) + BACKOFF_MIN_MS
        );
        return new Promise((resolve) => setTimeout(resolve, delay));
    }

    async function uploadAndSubmitWithRetry(blob, messageText) {
        const safeId = currentParticipant.identifier.replace(/[^a-zA-Z0-9_-]/g, '_');
        const fileName = `${safeId}_${Date.now()}.png`;
        let lastError = null;

        for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
            try {
                if (attempt > 1) {
                    elRetryStatus.textContent = `Antrean sibuk. Mencoba mengirim ulang (percobaan ${attempt} dari ${MAX_RETRIES})...`;
                    elRetryStatus.classList.remove('hidden');
                }

                const { error: uploadError } = await supabaseClient.storage
                    .from('signatures')
                    .upload(fileName, blob, {
                        contentType: 'image/png',
                        cacheControl: '31536000',
                        upsert: false
                    });

                if (uploadError) {
                    throw new Error(`Upload gagal: ${uploadError.message}`);
                }

                const { data: urlData } = supabaseClient.storage
                    .from('signatures')
                    .getPublicUrl(fileName);

                const publicUrl = urlData?.publicUrl;
                if (!publicUrl) {
                    throw new Error('Gagal mendapatkan URL publik tanda tangan.');
                }

                const { data: rpcResult, error: rpcError } = await supabaseClient.rpc('submit_signature', {
                    p_identifier: currentParticipant.identifier,
                    p_access_code: currentParticipant.access_code,
                    p_signature_url: publicUrl,
                    p_message: messageText || null
                });

                if (rpcError) {
                    throw new Error(`RPC gagal: ${rpcError.message}`);
                }

                if (!rpcResult || !rpcResult.success) {
                    if (rpcResult?.code === 'ALREADY_SIGNED') {
                        return {
                            alreadySigned: true,
                            signature_url: rpcResult.signature_url,
                            signed_at: rpcResult.signed_at
                        };
                    }
                    if (rpcResult?.code === 'INVALID_CREDENTIALS') {
                        const err = new Error(rpcResult.message || 'Data peserta tidak valid.');
                        err.nonRetryable = true;
                        throw err;
                    }
                    throw new Error(rpcResult?.message || 'Gagal menyimpan tanda tangan.');
                }

                return {
                    alreadySigned: false,
                    data: rpcResult
                };
            } catch (err) {
                lastError = err;
                if (err.nonRetryable || attempt >= MAX_RETRIES) {
                    break;
                }
                await sleepRandomBackoff();
            }
        }

        throw lastError || new Error('Terjadi gangguan jaringan. Silakan coba lagi.');
    }

    function setSubmitLoading(loading) {
        isSubmitting = loading;
        elBtnSubmit.disabled = loading;
        elBtnClear.disabled = loading;

        if (loading) {
            elBtnSubmit.innerHTML = `
                <i data-lucide="loader-2" class="w-4 h-4 animate-spin-fast"></i>
                <span>Mengirim Tanda Tangan...</span>
            `;
        } else {
            elBtnSubmit.innerHTML = `
                <i data-lucide="send" class="w-4 h-4"></i>
                <span>Kirim Tanda Tangan</span>
            `;
        }
        refreshIcons();
    }

    function setLoginLoading(loading) {
        elBtnLogin.disabled = loading;
        if (loading) {
            elBtnLogin.innerHTML = `
                <i data-lucide="loader-2" class="w-4 h-4 animate-spin-fast"></i>
                <span>Memproses...</span>
            `;
        } else {
            elBtnLogin.innerHTML = `
                <i data-lucide="log-in" class="w-4 h-4"></i>
                <span>Masuk &amp; Lanjutkan</span>
            `;
        }
        refreshIcons();
    }

    // Event: Login Form Submit (Site + Full Name)
    elLoginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        hideLoginError();

        let site = elInputSite.value.trim();
        const typedSite = elInputSiteSearch ? elInputSiteSearch.value.trim() : '';
        if (!site && typedSite) {
            const exact = availableSites.find((s) => s.toLowerCase() === typedSite.toLowerCase());
            if (exact) {
                site = exact;
                elInputSite.value = exact;
            }
        }
        const fullName = elInputFullName.value.trim();

        if (!site) {
            showLoginError('Silakan cari dan pilih Site dari daftar terlebih dahulu.');
            return;
        }
        if (!fullName) {
            showLoginError('Nama Lengkap wajib diisi.');
            return;
        }

        setLoginLoading(true);
        try {
            const result = await loginOrRegisterParticipant(site, fullName);
            if (!result || !result.valid) {
                showLoginError(result?.message || 'Gagal memproses data peserta.');
                return;
            }
            renderParticipantView(result, result.access_code);
        } catch (err) {
            showLoginError(err.message || 'Gagal terhubung ke server.');
        } finally {
            setLoginLoading(false);
        }
    });

    elBtnClear.addEventListener('click', () => {
        if (signaturePad && !isSubmitting) {
            signaturePad.clear();
            elCanvasPlaceholder.classList.remove('hidden');
        }
    });

    elBtnSubmit.addEventListener('click', async () => {
        if (isSubmitting || !currentParticipant) return;

        if (!signaturePad || signaturePad.isEmpty()) {
            await window.Swal.fire({
                icon: 'warning',
                title: 'Kanvas Kosong',
                text: 'Silakan bubuhkan tanda tangan Anda terlebih dahulu sebelum mengirim.',
                confirmButtonText: 'Mengerti',
                confirmButtonColor: '#0F172A'
            });
            return;
        }

        setSubmitLoading(true);
        elRetryStatus.classList.add('hidden');

        try {
            const pngBlob = await exportSignaturePngBlob();
            const messageText = elInputMessage ? elInputMessage.value.trim() : '';
            const result = await uploadAndSubmitWithRetry(pngBlob, messageText);

            elRetryStatus.classList.add('hidden');

            if (result.alreadySigned) {
                renderParticipantView({
                    ...currentParticipant,
                    has_signed: true,
                    signature_url: result.signature_url,
                    message: result.participant_message || '',
                    signed_at: result.signed_at
                }, currentParticipant.access_code);

                await window.Swal.fire({
                    icon: 'info',
                    title: 'Sudah Bertanda Tangan',
                    text: 'Data Anda tercatat sudah melakukan tanda tangan sebelumnya.',
                    confirmButtonText: 'Tutup',
                    confirmButtonColor: '#0F172A'
                });
                return;
            }

            renderParticipantView({
                ...currentParticipant,
                has_signed: true,
                signature_url: result.data.signature_url,
                message: result.data.participant_message || messageText,
                signed_at: result.data.signed_at
            }, currentParticipant.access_code);

            await window.Swal.fire({
                icon: 'success',
                title: 'Berhasil Terkirim',
                text: 'Terima kasih, tanda tangan dan kehadiran Anda telah tercatat.',
                confirmButtonText: 'Selesai',
                confirmButtonColor: '#0F172A'
            });
        } catch (err) {
            elRetryStatus.classList.add('hidden');
            await window.Swal.fire({
                icon: 'error',
                title: 'Pengiriman Gagal',
                text: err.message || 'Gagal mengirim tanda tangan setelah beberapa percobaan. Silakan coba lagi.',
                confirmButtonText: 'Coba Lagi',
                confirmButtonColor: '#0F172A'
            });
        } finally {
            setSubmitLoading(false);
        }
    });

    function handleLogout() {
        clearSession();
        elInputSite.value = '';
        if (elInputSiteSearch) elInputSiteSearch.value = '';
        elInputFullName.value = '';
        hideLoginError();
        if (window.history && window.history.replaceState) {
            window.history.replaceState({}, document.title, window.location.pathname);
        }
        showSection('login');
    }

    if (elInputSiteSearch && elSiteDropdownList) {
        elInputSiteSearch.addEventListener('focus', () => {
            renderSiteDropdown(elInputSiteSearch.value);
            elSiteDropdownList.classList.remove('hidden');
        });

        elInputSiteSearch.addEventListener('input', () => {
            elInputSite.value = '';
            renderSiteDropdown(elInputSiteSearch.value);
            elSiteDropdownList.classList.remove('hidden');
        });

        if (elBtnToggleSiteList) {
            elBtnToggleSiteList.addEventListener('click', () => {
                const isHidden = elSiteDropdownList.classList.contains('hidden');
                if (isHidden) {
                    renderSiteDropdown('');
                    elSiteDropdownList.classList.remove('hidden');
                    elInputSiteSearch.focus();
                } else {
                    elSiteDropdownList.classList.add('hidden');
                }
            });
        }

        document.addEventListener('click', (e) => {
            if (elSiteCombobox && !elSiteCombobox.contains(e.target)) {
                elSiteDropdownList.classList.add('hidden');
            }
        });
    }

    if (elInputMessage && elMessageCharCount) {
        elInputMessage.addEventListener('input', () => {
            elMessageCharCount.textContent = `${elInputMessage.value.length} / 160`;
        });
    }

    elBtnLogout.addEventListener('click', handleLogout);
    elBtnLogoutConfirmed.addEventListener('click', handleLogout);

    async function bootstrap() {
        refreshIcons();
        initSignaturePad();

        if (!isSupabaseConfigured) {
            elConfigWarning.classList.remove('hidden');
            await loadSitesDropdown();
            showSection('login');
            return;
        }

        // Load Site list for dropdown
        await loadSitesDropdown();

        // 1. Optional URL Query Parameters (?u=<identifier>&k=<access_code>)
        const params = new URLSearchParams(window.location.search);
        const urlUser = params.get('u');
        const urlKey = params.get('k');

        if (urlUser && urlKey) {
            showSection('loading');
            try {
                const result = await verifyParticipant(urlUser, urlKey);
                if (result && result.valid) {
                    renderParticipantView(result, urlKey);
                    return;
                }
                showSection('login');
                showLoginError('Tautan tidak valid atau peserta tidak ditemukan.');
                return;
            } catch (err) {
                showSection('login');
                showLoginError(err.message || 'Gagal memverifikasi tautan.');
                return;
            }
        }

        // 2. Check sessionStorage
        const saved = loadSession();
        if (saved) {
            showSection('loading');
            try {
                const result = await verifyParticipant(saved.identifier, saved.access_code);
                if (result && result.valid) {
                    renderParticipantView(result, saved.access_code);
                    return;
                }
                clearSession();
            } catch {
                clearSession();
            }
        }

        showSection('login');
    }

    document.addEventListener('DOMContentLoaded', bootstrap);
})();
