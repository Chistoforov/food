import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

// Проверяем наличие обязательных переменных окружения
if (!supabaseUrl) {
  throw new Error('VITE_SUPABASE_URL is required. Please check your environment variables.')
}

if (!supabaseAnonKey) {
  throw new Error('VITE_SUPABASE_ANON_KEY is required. Please check your environment variables.')
}

// Create Supabase client with Realtime configuration optimized for PWA
export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  realtime: {
    params: {
      eventsPerSecond: 10
    }
  },
  auth: {
    persistSession: true,
    autoRefreshToken: true,
  }
})

// Типы данных для TypeScript
export interface Product {
  id: number
  name: string
  original_name?: string
  name_ru?: string | null
  product_type?: string
  last_purchase: string
  avg_days: number | null
  predicted_end: string | null
  status: 'ending-soon' | 'ok' | 'calculating' | 'irregular'
  purchase_count: number
  family_id: number
  normalized_name?: string
  like_status?: -1 | 1 | null
  created_at: string
  updated_at: string
}

export interface Receipt {
  id: number
  external_id?: string
  date: string
  items_count: number
  total_amount: number
  status: string
  family_id: number
  created_at: string
}

export interface Family {
  id: number
  name: string
  member_count: number
  is_active: boolean
  created_at: string
  updated_at: string
}

export interface ProductHistory {
  id: number
  product_id: number
  catalog_product_id?: number
  date: string
  quantity: number
  family_id: number
  receipt_id?: number
  created_at: string
}

export interface MonthlyStats {
  id: number
  family_id: number
  month: string
  year: number
  total_spent: number
  receipts_count: number
  created_at: string
  updated_at: string
}

export interface UserProfile {
  id: string
  email: string
  family_id: number
  created_at: string
  updated_at?: string
}

export interface FamilyInvitation {
  id: number
  family_id: number
  email: string
  status: 'pending' | 'accepted' | 'rejected'
  created_at: string
}

export interface Recipe {
  id: number
  external_id: string
  url: string
  name_pt: string
  name_ru: string | null
  image_url: string | null
  category: string | null
  instructions_pt: string[] | null
  instructions_ru: string[] | null
  sitemap_lastmod: string | null
  scraped_at: string | null
  created_at: string
  updated_at: string
}

export interface RecipeIngredient {
  id: number
  recipe_id: number
  position: number
  raw_text: string
  name_pt: string
  name_ru: string | null
  quantity_text: string | null
  product_type: string | null
}

export interface RecipeWithIngredients extends Recipe {
  ingredients: RecipeIngredient[]
}

/**
 * Строка результата RPC `recipe_match` — совпадение рецепта с тем, что есть дома.
 * Считается в Postgres (migration_recipe_match.sql): клиент больше не тянет
 * 47k ингредиентов и не упирается в лимит PostgREST на 1000 строк.
 *
 * key_* считаются только по КЛЮЧЕВЫМ ингредиентам: специи, травы и базовая
 * кладовка (recipe_pantry_types.kind='staple') исключены, мусорные типы
 * классификатора ('ingredient', 'овощи', 'травы') — тоже.
 */
export interface RecipeMatch {
  id: number
  name_pt: string
  name_ru: string | null
  category: string | null
  image_url: string | null
  url: string
  is_treat: boolean
  key_total: number
  key_matched: number
  missing_count: number
  /** Чего не хватает (product_type), уже без кладовки и мусора. */
  missing_types: string[]
  /** Из недостающего — то, что семья когда-либо покупала (знакомое, легко докупить). */
  missing_known: string[]
  tier: 'complete' | 'missing_one' | 'missing_many'
  /** Сколько всего рецептов подходит под фильтр (для пагинации). */
  total_count: number
}

/** Счётчики для чипов фильтра вкладки «Рецепты». */
export interface RecipeMatchCounts {
  tier_all: number
  tier_complete: number
  tier_missing_one: number
  tier_missing_many: number
}

/** Подсказка «купи это — откроется N рецептов» (RPC `shopping_suggestions`). */
export interface ShoppingSuggestion {
  product_type: string
  /** Рецептов, где это последний недостающий продукт — купил и готовь. */
  unlocks_now: number
  /** В скольких почти готовых рецептах продукт вообще участвует. */
  appears_in: number
  /** Покупалось ли это когда-нибудь раньше. */
  ever_bought: boolean
  example_recipe: string | null
}
