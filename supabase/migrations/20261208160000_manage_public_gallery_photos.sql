CREATE TABLE IF NOT EXISTS public.property_gallery_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  src text NOT NULL CHECK (char_length(btrim(src)) BETWEEN 1 AND 2048),
  alt text NOT NULL CHECK (char_length(btrim(alt)) BETWEEN 3 AND 300),
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 120),
  category text NOT NULL CHECK (category IN ('The residences', 'Interiors', 'Architecture')),
  display_order integer NOT NULL DEFAULT 0,
  published boolean NOT NULL DEFAULT true,
  storage_path text UNIQUE CHECK (
    storage_path IS NULL OR (
      storage_path LIKE 'gallery/%'
      AND storage_path NOT LIKE '%..%'
      AND storage_path !~ '^/'
    )
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT property_gallery_photo_src_url
    CHECK (src ~* '^(https?://|/)'),
  CONSTRAINT property_gallery_photo_src_safe
    CHECK (src !~* '^//')
);

ALTER TABLE public.property_gallery_photos ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON public.property_gallery_photos TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.property_gallery_photos TO authenticated;

CREATE UNIQUE INDEX IF NOT EXISTS property_gallery_photos_src_idx
  ON public.property_gallery_photos (src);

DROP POLICY IF EXISTS "public_read_published_gallery_photos" ON public.property_gallery_photos;
CREATE POLICY "public_read_published_gallery_photos"
  ON public.property_gallery_photos
  FOR SELECT
  TO anon, authenticated
  USING (published = true);

DROP POLICY IF EXISTS "admin_manage_gallery_photos" ON public.property_gallery_photos;
CREATE POLICY "admin_manage_gallery_photos"
  ON public.property_gallery_photos
  FOR ALL
  TO authenticated
  USING ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
  WITH CHECK ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

INSERT INTO public.property_gallery_photos
  (src, alt, title, category, display_order)
VALUES
  ('/IMG_8664.JPG.jpeg', 'Bedroom with white bedding, dark accent wall and tiled floor', 'Residence A1', 'The residences', 1),
  ('/IMG_8666.JPG.jpeg', 'Bedroom with black panelled headboard, integrated lighting and grey curtains', 'Residence A2', 'The residences', 2),
  ('/IMG_8667.JPG.jpeg', 'Bedroom with wood-effect flooring and a built-in white wardrobe', 'Residence A3', 'The residences', 3),
  ('/IMG_8668.JPG.jpeg', 'Bedroom with wood flooring and a flush circular ceiling light', 'Residence B1', 'The residences', 4),
  ('/IMG_8670.JPG.jpeg', 'Bedroom with white bedding photographed from the window side', 'Residence B2', 'The residences', 5),
  ('/IMG_8671.JPG.jpeg', 'Bedroom with floating bedside shelves mounted to the headboard', 'Residence B3', 'The residences', 6),
  ('/IMG_8672.JPG.jpeg', 'Bedroom with a multi-door white wardrobe along the side wall', 'Residence C1', 'The residences', 7),
  ('/IMG_8758.JPG.jpeg', 'Bedroom with white linens, wooden nightstands and a deep blue accent wall', 'Residence C2', 'The residences', 8),
  ('/IMG_8759.JPG.jpeg', 'Bedroom with full-height curtains and grey tiled flooring', 'Bedroom detail', 'The residences', 9),
  ('/IMG_8760.JPG.jpeg', 'Bathroom with white vanity, toilet and a glass-enclosed shower', 'Bathroom and shower', 'Interiors', 10),
  ('/IMG_8767.JPG.jpeg', 'Fitted kitchen with dark cabinetry, oven, microwave and fridge-freezer', 'Fitted kitchen', 'Interiors', 11),
  ('/IMG_8771.JPG.jpeg', 'Open-plan living space connecting the dining area and the kitchen', 'Living and dining', 'Interiors', 12),
  ('/IMG_8761.JPG.jpeg', 'Bathroom with white wall tiles and a glass shower enclosure', 'Bathroom detail', 'Interiors', 13),
  ('/IMG_8772.JPG.jpeg', 'L-shaped kitchen with sink, hob and white worktops', 'Kitchen worktop', 'Interiors', 14),
  ('/IMG_8769.JPG.jpeg', 'Dining table with four grey upholstered chairs', 'Dining table', 'Interiors', 15),
  ('/IMG_8662.JPG.jpeg', 'Shaded balcony terrace with seating and a glass balustrade', 'Balcony terrace', 'Interiors', 16),
  ('/IMG_8763.JPG.jpeg', 'Bright bathroom with white fixtures and large wall tiles', 'Bathroom light', 'Interiors', 17),
  ('/IMG_8770.JPG.jpeg', 'Dining area beside the kitchen with tiled flooring', 'Dining beside the kitchen', 'Interiors', 18),
  ('/IMG_8650.JPG.jpeg', 'Demi Apartment building lit at night from the entrance driveway', 'The building at night', 'Architecture', 19),
  ('/IMG_8674.JPG.jpeg', 'Apartment building with terraced balconies and landscaped gardens', 'Terraced balconies', 'Architecture', 20),
  ('/IMG_8678.JPG.jpeg', 'Two-storey balcony with black steel framing and glass balustrades', 'Balcony framing', 'Architecture', 21),
  ('/IMG_8685.JPG.jpeg', 'Apartment facade at dusk with warm lighting beneath the balconies', 'Facade at dusk', 'Architecture', 22),
  ('/IMG_8663.JPG.jpeg', 'Upper terrace with seating overlooking the surrounding hills at twilight', 'Upper terrace', 'Architecture', 23),
  ('/IMG_8778.JPG.jpeg', 'Open-plan living room with grey sofas, coffee table and television', 'Living room', 'Architecture', 24),
  ('/IMG_8768.JPG.jpeg', 'Contemporary kitchen with dark cabinetry, white worktops and pendant lighting', 'Kitchen and living', 'Architecture', 25),
  ('/IMG_8777.JPG.jpeg', 'Living room with grey sofas, coffee table and a round ceiling light', 'Living space', 'Architecture', 26),
  ('/IMG_8665.JPG.jpeg', 'Bedroom with white linens, backlit headboard and full-height curtains', 'Bedroom in daylight', 'Architecture', 27)
ON CONFLICT (src) DO NOTHING;
