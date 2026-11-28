-- ============================================================================
-- Migration: Recipe matching на сервере
-- Дата: 2026-11-28
--
-- Проблема (см. notes/recipes-tab-diagnosis.md):
--   1. Клиент тянул recipes + recipe_ingredients целиком и упирался в лимит
--      PostgREST (1000 строк): приходили ингредиенты только для 79 рецептов
--      из 4383, остальные считались «не хватает 0» = «всё есть».
--   2. Специи/травы (петрушка, корица, лавровый лист...) в чеках не появляются
--      никогда и всегда считались дефицитом.
--   3. availableTypes выбрасывал status='ending-soon', хотя продукт ещё есть.
--
-- Решение: матчинг считается в Postgres, клиент получает готовый топ с
-- пагинацией. Плюс словарь «кладовки» и мусорных типов.
--
-- Идемпотентно: можно накатывать повторно.
-- ============================================================================

-- ============================================================================
-- 1. Словарь кладовки и мусорных типов
-- ============================================================================
-- kind = 'staple' — базовая кладовка: считаем, что это есть всегда (специи,
--                   травы, мука, масло, уксус). В чеки попадает раз в год и
--                   списывать такое в дефицит бессмысленно.
-- kind = 'ignore' — мусорные типы классификатора («ингредиент», «овощи»,
--                   «травы»): ни есть, ни купить нельзя, не учитываем вообще.

CREATE TABLE IF NOT EXISTS recipe_pantry_types (
  product_type TEXT PRIMARY KEY,
  kind         TEXT NOT NULL CHECK (kind IN ('staple', 'ignore')),
  notes        TEXT,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO recipe_pantry_types (product_type, kind, notes) VALUES
  -- соль/вода/сахар и прочая основа
  ('соль', 'staple', 'базовая кладовка'),
  ('соль морская', 'staple', 'базовая кладовка'),
  ('вода', 'staple', 'базовая кладовка'),
  ('сахар', 'staple', 'базовая кладовка'),
  ('сахарная пудра', 'staple', 'базовая кладовка'),
  ('ванильный сахар', 'staple', 'базовая кладовка'),
  ('мука пшеничная', 'staple', 'базовая кладовка'),
  ('кукурузный крахмал', 'staple', 'базовая кладовка'),
  ('разрыхлитель', 'staple', 'базовая кладовка'),
  ('дрожжи', 'staple', 'базовая кладовка'),
  ('сода', 'staple', 'базовая кладовка'),
  ('уксус', 'staple', 'базовая кладовка'),
  ('уксус бальзамический', 'staple', 'базовая кладовка'),
  -- масла
  ('оливковое масло', 'staple', 'базовая кладовка'),
  ('масло', 'staple', 'неспецифичный тип, обычно растительное масло'),
  ('масло растительное', 'staple', 'базовая кладовка'),
  ('масло подсолнечное', 'staple', 'базовая кладовка'),
  -- перцы и острое
  ('перец чёрный', 'staple', 'специя'),
  ('черный перец', 'staple', 'специя, альтернативное написание'),
  ('перец белый', 'staple', 'специя'),
  ('перец красный', 'staple', 'специя'),
  ('перец острый', 'staple', 'специя'),
  ('чили', 'staple', 'специя'),
  ('паприка', 'staple', 'специя'),
  -- сухие специи
  ('корица', 'staple', 'специя'),
  ('кориандр', 'staple', 'специя'),
  ('кумин', 'staple', 'специя'),
  ('тмин', 'staple', 'специя'),
  ('куркума', 'staple', 'специя'),
  ('шафран', 'staple', 'специя'),
  ('гвоздика', 'staple', 'специя'),
  ('кардамон', 'staple', 'специя'),
  ('мускатный орех', 'staple', 'специя'),
  ('бадьян', 'staple', 'специя'),
  ('анис', 'staple', 'специя'),
  ('ванилин', 'staple', 'специя'),
  ('какао', 'staple', 'кладовка'),
  -- травы (сушёные/свежие — в чеках не отслеживаются)
  ('петрушка', 'staple', 'зелень/трава'),
  ('мята', 'staple', 'зелень/трава'),
  ('базилик', 'staple', 'зелень/трава'),
  ('розмарин', 'staple', 'зелень/трава'),
  ('тимьян', 'staple', 'зелень/трава'),
  ('орегано', 'staple', 'зелень/трава'),
  ('лавровый лист', 'staple', 'зелень/трава'),
  ('укроп', 'staple', 'зелень/трава'),
  ('кинза', 'staple', 'зелень/трава'),
  ('шалфей', 'staple', 'зелень/трава'),
  ('майоран', 'staple', 'зелень/трава'),
  ('эстрагон', 'staple', 'зелень/трава'),
  ('приправа травы', 'staple', 'смесь приправ'),
  -- мусорные типы классификатора
  ('ингредиент', 'ignore', 'мусорный тип: классификатор не распознал'),
  ('травы', 'ignore', 'мусорный тип: слишком общий'),
  ('зелень', 'ignore', 'мусорный тип: слишком общий'),
  ('овощи', 'ignore', 'мусорный тип: слишком общий'),
  ('фрукты', 'ignore', 'мусорный тип: слишком общий'),
  ('специи', 'ignore', 'мусорный тип: слишком общий'),
  ('начинка', 'ignore', 'мусорный тип: слишком общий'),
  ('украшение', 'ignore', 'мусорный тип: слишком общий')
ON CONFLICT (product_type) DO UPDATE
  SET kind = EXCLUDED.kind,
      notes = EXCLUDED.notes,
      updated_at = NOW();

ALTER TABLE recipe_pantry_types ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "recipe_pantry_types readable by authenticated" ON recipe_pantry_types;
CREATE POLICY "recipe_pantry_types readable by authenticated" ON recipe_pantry_types
  FOR SELECT TO authenticated USING (true);

-- ============================================================================
-- 2. Категории рецептов: еда или «напитки и десерты»
-- ============================================================================
-- В базе 143 коктейля (Bebida) и ~357 десертов, которые лезли в топ списка.
-- Не удаляем — помечаем, чтобы клиент мог их отфильтровать чипом.

CREATE OR REPLACE FUNCTION public.recipe_is_treat(p_category TEXT)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $$
  SELECT COALESCE(p_category, '') IN ('Bebida', 'Doces e compotas', 'Sobremesas');
$$;

-- ============================================================================
-- 3. Что есть дома: типы продуктов в пределах срока годности
-- ============================================================================
-- Фикс бага 3: статус продукта не используется вовсе. 'ending-soon' значит
-- «заканчивается», то есть для рецепта он ещё ЕСТЬ. Единственный честный
-- признак — куплено не позже, чем срок годности (perishable_shelf_life),
-- для остального окно 45 дней.

CREATE OR REPLACE FUNCTION public.available_product_types(p_family_id INTEGER)
RETURNS TABLE (product_type TEXT)
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $$
  SELECT DISTINCT p.product_type
  FROM products p
  LEFT JOIN perishable_shelf_life sl ON sl.product_type = p.product_type
  WHERE p.family_id = p_family_id
    AND p.product_type IS NOT NULL
    AND p.last_purchase IS NOT NULL
    AND p.last_purchase >= CURRENT_DATE - COALESCE(sl.shelf_life_days, 45);
$$;

-- ============================================================================
-- 4. Ядро: совпадение рецептов с содержимым дома
-- ============================================================================
-- Возвращает по каждому пригодному рецепту:
--   key_total     — сколько ключевых ингредиентов (без кладовки и мусора)
--   key_matched   — сколько из них есть дома
--   missing_types — чего именно не хватает (массив product_type)
--   missing_known — из недостающего: что уже когда-либо покупалось
--
-- Отбрасываются рецепты, по которым нельзя дать честный ответ:
--   < 3 ингредиентов, есть ингредиенты без product_type, нет ключевых.

CREATE OR REPLACE FUNCTION public.recipe_match_rows(p_family_id INTEGER)
RETURNS TABLE (
  recipe_id     INTEGER,
  key_total     INTEGER,
  key_matched   INTEGER,
  missing_types TEXT[],
  missing_known TEXT[]
)
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $$
  WITH avail AS (
    SELECT product_type FROM available_product_types(p_family_id)
  ),
  ever AS (
    SELECT DISTINCT product_type
    FROM products
    WHERE family_id = p_family_id AND product_type IS NOT NULL
  ),
  ing AS (
    SELECT
      ri.recipe_id,
      ri.product_type,
      pt.kind,
      (ri.product_type IS NULL) AS untyped
    FROM recipe_ingredients ri
    LEFT JOIN recipe_pantry_types pt ON pt.product_type = ri.product_type
  ),
  per_recipe AS (
    SELECT
      i.recipe_id,
      COUNT(*)                                         AS ing_total,
      COUNT(*) FILTER (WHERE i.untyped)                AS untyped_count,
      COUNT(DISTINCT i.product_type)
        FILTER (WHERE NOT i.untyped AND i.kind IS NULL) AS key_total,
      COUNT(DISTINCT i.product_type) FILTER (
        WHERE NOT i.untyped AND i.kind IS NULL
          AND i.product_type IN (SELECT product_type FROM avail)
      )                                                 AS key_matched,
      ARRAY_AGG(DISTINCT i.product_type) FILTER (
        WHERE NOT i.untyped AND i.kind IS NULL
          AND i.product_type NOT IN (SELECT product_type FROM avail)
      )                                                 AS missing_types,
      ARRAY_AGG(DISTINCT i.product_type) FILTER (
        WHERE NOT i.untyped AND i.kind IS NULL
          AND i.product_type NOT IN (SELECT product_type FROM avail)
          AND i.product_type IN (SELECT product_type FROM ever)
      )                                                 AS missing_known
    FROM ing i
    GROUP BY i.recipe_id
  )
  SELECT
    pr.recipe_id,
    pr.key_total::INTEGER,
    pr.key_matched::INTEGER,
    COALESCE(pr.missing_types, ARRAY[]::TEXT[]),
    COALESCE(pr.missing_known, ARRAY[]::TEXT[])
  FROM per_recipe pr
  WHERE pr.ing_total >= 3
    AND pr.untyped_count = 0
    AND pr.key_total > 0;
$$;

-- ============================================================================
-- 5. Публичный RPC для вкладки «Рецепты» — с пагинацией и фильтрами
-- ============================================================================
-- p_tier: 'all' | 'complete' (ничего докупать не нужно) | 'missing_one' | 'missing_many'
-- p_include_treats: включать ли напитки/десерты
-- Сортировка: сначала то, что можно готовить сейчас, затем по числу
-- недостающих продуктов, затем по «насыщенности» рецепта.

CREATE OR REPLACE FUNCTION public.recipe_match(
  p_family_id      INTEGER,
  p_lang           TEXT    DEFAULT 'ru',
  p_tier           TEXT    DEFAULT 'all',
  p_search         TEXT    DEFAULT NULL,
  p_include_treats BOOLEAN DEFAULT false,
  p_limit          INTEGER DEFAULT 50,
  p_offset         INTEGER DEFAULT 0
)
RETURNS TABLE (
  id            INTEGER,
  name_pt       TEXT,
  name_ru       TEXT,
  category      TEXT,
  image_url     TEXT,
  url           TEXT,
  is_treat      BOOLEAN,
  key_total     INTEGER,
  key_matched   INTEGER,
  missing_count INTEGER,
  missing_types TEXT[],
  missing_known TEXT[],
  tier          TEXT,
  total_count   BIGINT
)
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $$
  WITH m AS (
    SELECT * FROM recipe_match_rows(p_family_id)
  ),
  joined AS (
    SELECT
      r.id,
      r.name_pt,
      r.name_ru,
      r.category,
      r.image_url,
      r.url,
      recipe_is_treat(r.category) AS is_treat,
      m.key_total,
      m.key_matched,
      (m.key_total - m.key_matched) AS missing_count,
      m.missing_types,
      m.missing_known,
      CASE
        WHEN m.key_total - m.key_matched = 0 THEN 'complete'
        WHEN m.key_total - m.key_matched = 1 THEN 'missing_one'
        ELSE 'missing_many'
      END AS tier
    FROM recipes r
    JOIN m ON m.recipe_id = r.id
    WHERE r.scraped_at IS NOT NULL
  ),
  filtered AS (
    SELECT * FROM joined j
    WHERE (p_include_treats OR NOT j.is_treat)
      AND (p_tier = 'all' OR j.tier = p_tier)
      AND (
        p_search IS NULL OR BTRIM(p_search) = ''
        OR j.name_pt ILIKE '%' || BTRIM(p_search) || '%'
        OR COALESCE(j.name_ru, '') ILIKE '%' || BTRIM(p_search) || '%'
        OR COALESCE(j.category, '') ILIKE '%' || BTRIM(p_search) || '%'
      )
  )
  SELECT
    f.id, f.name_pt, f.name_ru, f.category, f.image_url, f.url, f.is_treat,
    f.key_total, f.key_matched, f.missing_count, f.missing_types, f.missing_known,
    f.tier,
    COUNT(*) OVER () AS total_count
  FROM filtered f
  ORDER BY
    f.missing_count ASC,
    CARDINALITY(f.missing_known) DESC,   -- докупать знакомое проще, чем экзотику
    f.key_total DESC,                    -- из равных — более «настоящий» рецепт
    CASE WHEN p_lang = 'pt' THEN f.name_pt ELSE COALESCE(f.name_ru, f.name_pt) END ASC
  LIMIT GREATEST(p_limit, 1) OFFSET GREATEST(p_offset, 0);
$$;

-- ============================================================================
-- 6. Счётчики для чипов фильтра
-- ============================================================================

CREATE OR REPLACE FUNCTION public.recipe_match_counts(
  p_family_id      INTEGER,
  p_include_treats BOOLEAN DEFAULT false
)
RETURNS TABLE (
  tier_all         BIGINT,
  tier_complete    BIGINT,
  tier_missing_one BIGINT,
  tier_missing_many BIGINT
)
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $$
  WITH j AS (
    SELECT (m.key_total - m.key_matched) AS missing_count
    FROM recipes r
    JOIN recipe_match_rows(p_family_id) m ON m.recipe_id = r.id
    WHERE r.scraped_at IS NOT NULL
      AND (p_include_treats OR NOT recipe_is_treat(r.category))
  )
  SELECT
    COUNT(*),
    COUNT(*) FILTER (WHERE missing_count = 0),
    COUNT(*) FILTER (WHERE missing_count = 1),
    COUNT(*) FILTER (WHERE missing_count >= 2)
  FROM j;
$$;

-- ============================================================================
-- 7. «Купи минимум» — что докупить, чтобы открылось больше рецептов
-- ============================================================================
-- Для каждого недостающего продукта: сколько рецептов он разблокирует сразу
-- (unlocks_now — он последний недостающий) и в скольких вообще участвует
-- среди почти готовых рецептов (appears_in).

CREATE OR REPLACE FUNCTION public.shopping_suggestions(
  p_family_id      INTEGER,
  p_max_missing    INTEGER DEFAULT 3,
  p_include_treats BOOLEAN DEFAULT false,
  p_limit          INTEGER DEFAULT 20
)
RETURNS TABLE (
  product_type   TEXT,
  unlocks_now    BIGINT,
  appears_in     BIGINT,
  ever_bought    BOOLEAN,
  example_recipe TEXT
)
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $$
  WITH ever AS (
    SELECT DISTINCT products.product_type
    FROM products
    WHERE family_id = p_family_id AND product_type IS NOT NULL
  ),
  cand AS (
    SELECT
      r.id,
      COALESCE(r.name_ru, r.name_pt) AS name,
      (m.key_total - m.key_matched)  AS missing_count,
      m.missing_types
    FROM recipes r
    JOIN recipe_match_rows(p_family_id) m ON m.recipe_id = r.id
    WHERE r.scraped_at IS NOT NULL
      AND (p_include_treats OR NOT recipe_is_treat(r.category))
      AND (m.key_total - m.key_matched) BETWEEN 1 AND GREATEST(p_max_missing, 1)
  ),
  exploded AS (
    SELECT c.id, c.name, c.missing_count, t AS product_type
    FROM cand c, UNNEST(c.missing_types) AS t
  )
  SELECT
    e.product_type,
    COUNT(*) FILTER (WHERE e.missing_count = 1)              AS unlocks_now,
    COUNT(*)                                                  AS appears_in,
    (e.product_type IN (SELECT product_type FROM ever))        AS ever_bought,
    (ARRAY_AGG(e.name ORDER BY e.missing_count ASC, e.name ASC))[1] AS example_recipe
  FROM exploded e
  GROUP BY e.product_type
  ORDER BY unlocks_now DESC, appears_in DESC, e.product_type ASC
  LIMIT GREATEST(p_limit, 1);
$$;

-- ============================================================================
-- 8. Индексы и права
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_recipe_ingredients_product_type
  ON recipe_ingredients(product_type);
CREATE INDEX IF NOT EXISTS idx_products_family_product_type
  ON products(family_id, product_type);

GRANT EXECUTE ON FUNCTION public.recipe_is_treat(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.available_product_types(INTEGER) TO authenticated;
GRANT EXECUTE ON FUNCTION public.recipe_match_rows(INTEGER) TO authenticated;
GRANT EXECUTE ON FUNCTION public.recipe_match(INTEGER, TEXT, TEXT, TEXT, BOOLEAN, INTEGER, INTEGER) TO authenticated;
GRANT EXECUTE ON FUNCTION public.recipe_match_counts(INTEGER, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.shopping_suggestions(INTEGER, INTEGER, BOOLEAN, INTEGER) TO authenticated;
