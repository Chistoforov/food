import { useEffect, useState } from 'react'
import { Modal, EmptyState } from './ds'
import { useLanguage } from '../contexts/LanguageContext'
import { SupabaseService } from '../services/supabaseService'
import type { Recipe, RecipeIngredient, RecipeMatch } from '../lib/supabase'
import { displayType, type TypeTranslationMaps } from '../lib/typeI18n'

interface RecipeSheetProps {
  recipeId: number
  /** Строка матчинга из recipe_match — источник правды по «чего не хватает». */
  match: RecipeMatch
  /** Типы продуктов, которые есть дома (RPC available_product_types). */
  availableTypes: Set<string>
  typeTranslations: TypeTranslationMaps
  onClose: () => void
}

/**
 * Карточка рецепта. Ингредиенты и инструкции грузятся лениво при открытии —
 * список больше не держит в памяти ингредиенты всех рецептов.
 *
 * Наверху — список покупок: что именно докупить, чтобы приготовить это блюдо.
 */
const RecipeSheet: React.FC<RecipeSheetProps> = ({
  recipeId,
  match,
  availableTypes,
  typeTranslations,
  onClose,
}) => {
  const { language } = useLanguage()
  const lang: 'ru' | 'pt' = language

  const [recipe, setRecipe] = useState<Recipe | null>(null)
  const [ingredients, setIngredients] = useState<RecipeIngredient[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      setLoading(true)
      setError(null)
      try {
        const detail = await SupabaseService.getRecipeDetail(recipeId)
        if (cancelled) return
        if (!detail) {
          setError('not found')
          return
        }
        setRecipe(detail.recipe)
        setIngredients(detail.ingredients)
      } catch (err) {
        if (cancelled) return
        console.error('recipe detail failed:', err)
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [recipeId])

  const t = lang === 'pt'
    ? {
        close: 'Fechar', category: 'Categoria', ingredients: 'Ingredientes',
        instructions: 'Preparação', open: 'Abrir no Pingo Doce',
        have: 'em casa', missing: 'em falta', loading: 'A carregar…',
        errorTitle: 'Erro ao carregar',
        shopTitle: 'Para cozinhar, comprar',
        allSet: 'Tens tudo o que é preciso',
        pantryNote: 'Sal, especiarias e ervas não são contados.',
      }
    : {
        close: 'Закрыть', category: 'Категория', ingredients: 'Ингредиенты',
        instructions: 'Приготовление', open: 'Открыть на Pingo Doce',
        have: 'есть', missing: 'нет', loading: 'Загрузка…',
        errorTitle: 'Не удалось загрузить',
        shopTitle: 'Чтобы приготовить, купить',
        allSet: 'Всё нужное есть дома',
        pantryNote: 'Соль, специи и травы не учитываются.',
      }

  const showType = (type: string) => displayType(type, lang, typeTranslations)

  const steps: string[] | null = recipe
    ? lang === 'pt'
      ? recipe.instructions_pt
      : (recipe.instructions_ru && recipe.instructions_ru.length > 0
          ? recipe.instructions_ru
          : recipe.instructions_pt)
    : null

  const title = lang === 'pt' ? match.name_pt : (match.name_ru || match.name_pt)

  // Ингредиент считается «есть», если его тип в наличии ИЛИ он вообще не
  // участвует в подсчёте (специи/кладовка — их нет в missing_types).
  const missingSet = new Set(match.missing_types)
  const isMissing = (ing: RecipeIngredient) =>
    Boolean(ing.product_type && missingSet.has(ing.product_type))
  const isPantry = (ing: RecipeIngredient) =>
    Boolean(ing.product_type) &&
    !missingSet.has(ing.product_type as string) &&
    !availableTypes.has(ing.product_type as string)

  return (
    <Modal open title={title} onClose={onClose} closeLabel={t.close}>
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        {match.image_url && (
          <img
            src={match.image_url}
            alt={title}
            style={{
              width: '100%',
              maxHeight: 260,
              objectFit: 'cover',
              display: 'block',
              background: 'var(--surface-sunken)',
            }}
          />
        )}

        <div style={{ padding: 'var(--space-6) var(--space-7)', display: 'flex', flexDirection: 'column', gap: 'var(--space-6)' }}>
          {/* Список покупок — первое, что видно. */}
          <div
            style={{
              padding: 'var(--space-5) var(--space-6)',
              borderRadius: 'var(--radius-sm)',
              background: match.missing_count === 0 ? 'rgba(45,135,90,0.10)' : 'var(--surface-sunken)',
              border: '1px solid var(--line-hairline)',
            }}
          >
            {match.missing_count === 0 ? (
              <div style={{ font: 'var(--type-label)', color: '#256a48' }}>{t.allSet}</div>
            ) : (
              <>
                <div style={{ font: 'var(--type-meta)', color: 'var(--text-tertiary)', marginBottom: 'var(--space-3)' }}>
                  {t.shopTitle}
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3)' }}>
                  {match.missing_types.map((type) => (
                    <span
                      key={type}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        padding: '3px 10px',
                        borderRadius: 999,
                        background: 'var(--surface-card)',
                        border: '1px solid var(--line-strong)',
                        font: 'var(--type-meta)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      {showType(type)}
                    </span>
                  ))}
                </div>
              </>
            )}
            <div style={{ font: 'var(--type-meta)', color: 'var(--text-tertiary)', marginTop: 'var(--space-4)' }}>
              {t.pantryNote}
            </div>
          </div>

          {match.category && (
            <div style={{ font: 'var(--type-meta)', color: 'var(--text-tertiary)' }}>
              {t.category}: {match.category}
            </div>
          )}

          {loading ? (
            <EmptyState title={t.loading} />
          ) : error ? (
            <EmptyState title={t.errorTitle} description={error} />
          ) : (
            <>
              <div>
                <div style={{ font: 'var(--type-section)', color: 'var(--text-primary)', marginBottom: 'var(--space-4)' }}>
                  {t.ingredients}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column' }}>
                  {ingredients.map((ing) => {
                    const missing = isMissing(ing)
                    const pantry = isPantry(ing)
                    const display = lang === 'pt' ? ing.raw_text : (ing.name_ru || ing.name_pt)
                    const qty = lang === 'ru' && ing.quantity_text ? ing.quantity_text : null
                    return (
                      <div
                        key={ing.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 'var(--space-4)',
                          padding: 'var(--space-3) 0',
                          borderTop: '1px solid var(--line-hairline)',
                        }}
                      >
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            width: 20,
                            height: 20,
                            borderRadius: 999,
                            background: missing ? 'rgba(180,80,80,0.14)' : 'rgba(45,135,90,0.18)',
                            color: missing ? '#8a3535' : '#256a48',
                            font: 'var(--type-meta)',
                            flex: 'none',
                            opacity: pantry ? 0.45 : 1,
                          }}
                          aria-label={missing ? t.missing : t.have}
                          title={missing ? t.missing : t.have}
                        >
                          {missing ? '·' : '✓'}
                        </span>
                        <span
                          style={{
                            flex: 1,
                            color: missing ? 'var(--text-primary)' : 'var(--text-secondary)',
                            font: 'var(--type-body)',
                            fontWeight: missing ? 'var(--fw-medium)' : undefined,
                          }}
                        >
                          {display}
                        </span>
                        {qty && (
                          <span style={{ font: 'var(--type-meta)', color: 'var(--text-tertiary)', flex: 'none' }}>
                            {qty}
                          </span>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>

              {steps && steps.length > 0 && (
                <div>
                  <div style={{ font: 'var(--type-section)', color: 'var(--text-primary)', marginBottom: 'var(--space-4)' }}>
                    {t.instructions}
                  </div>
                  <ol style={{ margin: 0, paddingLeft: 'var(--space-6)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
                    {steps.map((step, i) => (
                      <li
                        key={i}
                        style={{
                          font: 'var(--type-body)',
                          color: 'var(--text-primary)',
                          lineHeight: 1.5,
                        }}
                      >
                        {step}
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </>
          )}

          <a
            href={match.url}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              minHeight: 44,
              padding: '0 var(--space-6)',
              border: '1px solid var(--stone-900)',
              borderRadius: 'var(--radius-sm)',
              background: 'var(--stone-900)',
              color: 'var(--text-inverse)',
              font: 'var(--type-label)',
              textDecoration: 'none',
            }}
          >
            {t.open}
          </a>
        </div>
      </div>
    </Modal>
  )
}

export default RecipeSheet
