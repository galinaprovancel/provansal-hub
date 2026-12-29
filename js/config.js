// Вставь данные своего проекта Supabase. Publishable (anon) ключ можно хранить открыто.
// Никогда не вставляй сюда secret / service_role ключ!
const SUPABASE_URL = 'https://brbjhbhkquvhuyrwrwei.supabase.co';   // https://xxxx.supabase.co
const SUPABASE_KEY = 'sb_publishable_EEDlqrrudkccbBpuyQSPtg_ZEwlUPNq';   // sb_publishable_...
const db = SUPABASE_URL ? supabase.createClient(SUPABASE_URL, SUPABASE_KEY) : null;
