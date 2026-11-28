import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Card, SearchField, FilterChip, RecipeRow, EmptyState, Button, SectionHeader } from './ds'
import { useLanguage } from '../contexts/LanguageContext'
import { SupabaseService } from '../services/supabaseService'
import type { RecipeMatch, RecipeMatchCounts, ShoppingSuggestion } from '../lib/supabase'
import { displayType, type TypeTranslationMaps } from '../lib/typeI18n'
import RecipeSheet from './RecipeSheet'

interface RecipesPageProps {
  familyId: number
  typeTranslations: TypeTranslationMaps
}

const PAGE_SIZE = 20
type Tier = 'all' | 'complete' | 'missing_one' | 'missing_many'

const EMPTY_COUNTS: RecipeMatchCounts = {
  tier_all: 0,
  tier_complete: 0,
  tier_missing_one: 0,
  tier_missing_many: 0,
}

/**
 * Вкладка «Рецепты».
 *
 * Матчинг «что есть дома → что можно приготовить» считается в Postgres
 * (RPC recipe_match, см. migration_recipe_match.sql). Раньше страница тянула
 * все рецепты и все 47k ингредиентов в браузер, упиралась в лимит PostgREST
 * на 1000 строк и показывала «не хватает 0» для 921 рецепта из 1000.
 */
const RecipesPage: React.FC<RecipesPageProps> = ({ familyId, typeTranslations }) => {
  const { language } = useLanguage()
  const lang: 'ru' | 'pt' = language

  const [q, setQ] = useState('')
  const [debouncedQ, setDebouncedQ] = useState('')
  const [tier, setTier] = useState<Tier>('all')
  const [includeTreats, setIncludeTreats] = useState(false)

  const [rows, setRows] = useState<RecipeMatch[]>([])
  const [totalCount, setTotalCount] = useState(0)
  const [counts, setCounts] = useState<RecipeMatchCounts>(EMPTY_COUNTS)
  const [suggestions, setSuggestions] = useState<ShoppingSuggestion[]>([])
  const [availableTypes, setAvailableTypes] = useState<Set<string>>(new Set())

  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [openId, setOpenId] = useState<number | null>(null)

  const reqId = useRef(0)

  const t = lang === 'pt'
    ? {
        search: 'Encontrar receita', clear: 'Limpar',
        all: 'Todas', complete: 'Dá para cozinhar', missing_one: 'Falta 1', missing_many: 'Faltam 2+',
        treats: 'Bebidas e doces',
        emptyTitle: 'Sem receitas', emptyDesc: 'A base de receitas ainda está a ser preenchida.',
        noMatchTitle: 'Nada encontrado', noMatchDesc: 'Tenta outro nome ou remove o filtro.',
        loadMore: 'Mostrar mais', loading: 'A carregar…',
        errorTitle: 'Erro ao carregar', retry: 'Tentar de novo',
        shopTitle: 'Comprar primeiro', shopHint: 'O que abre mais receitas de uma vez',
        unlocks: (n: number) => `+${n} receitas`,
        appears: (n: number) => `em ${n} receitas`,
        newForYou: 'novo',
      }
    : {
        search: 'Найти рецепт', clear: 'Сброс',
        all: 'Все', complete: 'Можно готовить', missing_one: 'Докупить 1', missing_many: 'Докупить 2+',
        treats: 'Напитки и десерты',
        emptyTitle: 'Пока нет рецептов', emptyDesc: 'База рецептов ещё заполняется.',
        noMatchTitle: 'Ничего не найдено', noMatchDesc: 'Попробуй другое название или сними фильтр.',
        loadMore: 'Показать ещё', loading: 'Загрузка…',
        errorTitle: 'Не удалось загрузить', retry: 'Повторить',
        shopTitle: 'Что докупить', shopHint: 'Эти продукты открывают больше всего рецептов',
        unlocks: (n: number) => `+${n} рецептов`,
        appears: (n: number) => `в ${n} рецептах`,
        newForYou: 'новый',
      }

  // Перевод product_type для показа — в базе они на русском.
  const showType = useCallback(
    (type: string) => displayType(type, lang, typeTranslations),
    [lang, typeTranslations],
  )

  useEffect(() => {
    const id = setTimeout(() => setDebouncedQ(q), 300)
    return () => clearTimeout(id)
  }, [q])

  // Первая страница + счётчики + подсказки покупок.
  const load = useCallback(async () => {
    if (!familyId) return
    const myReq = ++reqId.current
    setLoading(true)
    setError(null)
    try {
      const [page, cnt, sugg, avail] = await Promise.all([
        SupabaseService.getRecipeMatches(familyId, {
          lang, tier, search: debouncedQ, includeTreats, limit: PAGE_SIZE, offset: 0,
        }),
        SupabaseService.getRecipeMatchCounts(familyId, includeTreats),
        SupabaseService.getShoppingSuggestions(familyId, { includeTreats, limit: 8 }),
        SupabaseService.getAvailableProductTypes(familyId),
      ])
      if (myReq !== reqId.current) return
      setRows(page.rows)
      setTotalCount(page.totalCount)
      setCounts(cnt)
      setSuggestions(sugg)
      setAvailableTypes(new Set(avail))
    } catch (err) {
      if (myReq !== reqId.current) return
      console.error('recipe match failed:', err)
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      if (myReq === reqId.current) setLoading(false)
    }
  }, [familyId, lang, tier, debouncedQ, includeTreats])

  useEffect(() => { void load() }, [load])

  const loadMore = async () => {
    if (loadingMore || rows.length >= totalCount) return
    setLoadingMore(true)
    try {
      const page = await SupabaseService.getRecipeMatches(familyId, {
        lang, tier, search: debouncedQ, includeTreats, limit: PAGE_SIZE, offset: rows.length,
      })
      setRows((prev) => [...prev, ...page.rows])
      setTotalCount(page.totalCount)
    } catch (err) {
      console.error('recipe match page failed:', err)
    } finally {
      setLoadingMore(false)
    }
  }

  const openRecipe = useMemo(
    () => (openId != null ? rows.find((r) => r.id === openId) ?? null : null),
    [openId, rows],
  )

  const hasMore = rows.length < totalCount

  return (
    <div style={{ padding: '0 var(--gutter-mobile) var(--space-12)', maxWidth: 'var(--content-max)', margin: '0 auto' }}>
      <div style={{ paddingTop: 'var(--space-3)' }}>
        <SearchField
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onClear={() => setQ('')}
          placeholder={t.search}
          clearLabel={t.clear}
        />
      </div>

      <div style={{ display: 'flex', gap: 'var(--space-4)', overflowX: 'auto', padding: 'var(--space-6) 0' }}>
        <FilterChip selected={tier === 'complete'} count={counts.tier_complete} onClick={() => setTier('complete')}>
          {t.complete}
        </FilterChip>
        <FilterChip selected={tier === 'missing_one'} count={counts.tier_missing_one} onClick={() => setTier('missing_one')}>
          {t.missing_one}
        </FilterChip>
        <FilterChip selected={tier === 'missing_many'} count={counts.tier_missing_many} onClick={() => setTier('missing_many')}>
          {t.missing_many}
        </FilterChip>
        <FilterChip selected={tier === 'all'} count={counts.tier_all} onClick={() => setTier('all')}>
          {t.all}
        </FilterChip>
        <FilterChip selected={includeTreats} onClick={() => setIncludeTreats((v) => !v)}>
          {t.treats}
        </FilterChip>
      </div>

      {/* «Купи минимум» — главная идея вкладки: не счёт ингредиентов, а список покупок. */}
      {suggestions.length > 0 && (
        <div style={{ paddingBottom: 'var(--space-6)' }}>
          <SectionHeader>{t.shopTitle}</SectionHeader>
          <Card padded={false}>
            <div style={{ padding: 'var(--space-5) var(--space-7) 0', font: 'var(--type-meta)', color: 'var(--text-tertiary)' }}>
              {t.shopHint}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-4)', padding: 'var(--space-5) var(--space-7) var(--space-6)' }}>
              {suggestions.map((s) => (
                <button
                  key={s.product_type}
                  type="button"
                  onClick={() => { setQ(''); setTier('missing_one') }}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'flex-start',
                    gap: 2,
                    padding: 'var(--space-4) var(--space-5)',
                    background: 'var(--surface-sunken)',
                    border: '1px solid var(--line-hairline)',
                    borderRadius: 'var(--radius-sm)',
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <span style={{ font: 'var(--type-label)', color: 'var(--text-primary)' }}>
                    {showType(s.product_type)}
                    {!s.ever_bought && (
                      <span style={{ font: 'var(--type-meta)', color: 'var(--text-tertiary)', marginLeft: 6 }}>
                        · {t.newForYou}
                      </span>
                    )}
                  </span>
                  <span style={{ font: 'var(--type-meta)', color: 'var(--text-secondary)' }}>
                    {s.unlocks_now > 0 ? t.unlocks(s.unlocks_now) : t.appears(s.appears_in)}
                  </span>
                </button>
              ))}
            </div>
          </Card>
        </div>
      )}

      {error ? (
        <Card>
          <EmptyState title={t.errorTitle} description={error} />
          <div style={{ display: 'flex', justifyContent: 'center', padding: 'var(--space-6)' }}>
            <Button onClick={() => void load()}>{t.retry}</Button>
          </div>
        </Card>
      ) : loading ? (
        <Card><EmptyState title={t.loading} /></Card>
      ) : rows.length === 0 ? (
        <Card>
          <EmptyState
            title={counts.tier_all === 0 ? t.emptyTitle : t.noMatchTitle}
            description={counts.tier_all === 0 ? t.emptyDesc : t.noMatchDesc}
          />
        </Card>
      ) : (
        <Card padded={false}>
          {rows.map((r, i) => (
            <RecipeRow
              key={r.id}
              first={i === 0}
              name={lang === 'ru' ? (r.name_ru || r.name_pt) : r.name_pt}
              category={r.category}
              imageUrl={r.image_url}
              matched={r.key_matched}
              total={r.key_total}
              tier={r.tier}
              missingTypes={r.missing_types.map(showType)}
              lang={lang}
              onClick={() => setOpenId(r.id)}
            />
          ))}
        </Card>
      )}

      {!loading && hasMore && (
        <div style={{ display: 'flex', justifyContent: 'center', paddingTop: 'var(--space-8)' }}>
          <Button onClick={() => void loadMore()} disabled={loadingMore}>
            {loadingMore ? t.loading : t.loadMore}
          </Button>
        </div>
      )}

      {openRecipe && (
        <RecipeSheet
          recipeId={openRecipe.id}
          match={openRecipe}
          availableTypes={availableTypes}
          typeTranslations={typeTranslations}
          onClose={() => setOpenId(null)}
        />
      )}
    </div>
  )
}

export default RecipesPage
