/**
 * Supabase Client Configuration
 * Ganti SUPABASE_URL dan SUPABASE_ANON_KEY dengan kredensial proyek Supabase Anda.
 */
const SUPABASE_URL = 'https://meyguomrdzushevvrsix.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im1leWd1b21yZHp1c2hldnZyc2l4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTcyOTc1OTksImV4cCI6MjExMjg3MzU5OX0.66PyzQVtKFiYd7DEhgMXVcAkVbVQGRifRbhxs9N2DBk';

const isSupabaseConfigured =
    SUPABASE_URL !== 'https://YOUR_PROJECT_ID.supabase.co' &&
    SUPABASE_ANON_KEY !== 'YOUR_SUPABASE_ANON_KEY' &&
    SUPABASE_URL.startsWith('https://');

let supabaseClient = null;

if (typeof window !== 'undefined' && window.supabase && isSupabaseConfigured) {
    supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: {
            persistSession: true,
            autoRefreshToken: true
        }
    });
}

window.APP_CONFIG = {
    SUPABASE_URL,
    SUPABASE_ANON_KEY,
    isSupabaseConfigured,
    supabaseClient
};
