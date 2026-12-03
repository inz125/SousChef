import { createClient } from '@supabase/supabase-js'
import { requireSignedIn } from './requireSignedIn'

const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

export const supabase = createClient(import.meta.env.VITE_SUPABASE_URL, anonKey, {
  global: { fetch: requireSignedIn((...args) => fetch(...args), anonKey) },
})
