# 03. Prompts Secuenciales para Antigravity CLI

Ejecuta estos prompts uno a uno en **Antigravity CLI** dentro de la carpeta raíz donde quieras crear el proyecto. Verifica que cada fase compila y funciona antes de lanzar el siguiente prompt.

---

### Prompt 1 — Inicialización del Proyecto y Doble Pantalla Sincronizada (Fase 1)
```text
Crea desde cero una aplicación de escritorio llamada "pixelforge-studio" usando Electron, React, TypeScript, Vite (con electron-vite), Tailwind CSS y Zustand.

Requisitos de esta primera fase:
1. Estructura limpia separando `electron/` (main.ts y preload.ts con contextBridge seguro) y `src/` (interfaz React).
2. Tema oscuro profesional inspirado en herramientas de pixel art (fondos #14171c, paneles #1c2026, bordes #2c323b).
3. En `preload.ts`, expón métodos seguros para abrir diálogos nativos de selección de imágenes (PNG, JPG, WebP), leer archivos como ArrayBuffer/Base64 y guardar archivos binarios en disco.
4. Crea el componente `DualViewport.tsx` que ocupe el área central con dos paneles sincronizados lado a lado:
   - Panel izquierdo: "Imagen Original".
   - Panel derecho: "Vista Pixel Art" con `image-rendering: pixelated` e `imageSmoothingEnabled = false`.
   - Ambos paneles deben compartir exactamente el mismo nivel de zoom (desde 50% hasta 1600% con rueda del ratón) y desplazamiento (pan arrastrando con botón central o Espacio + clic).
   - Añade una barra superior con controles para: Cargar Imagen, ajustar Zoom, activar/desactivar una rejilla visual superpuesta (16x16, 32x32, 64x64 o personalizado con offset X/Y) y alternar entre modo Lado a Lado y modo Cortina Comparadora (Split View).
5. Asegúrate de que el proyecto compile sin errores de TypeScript y deje listo `npm run dev`.
```

---

### Prompt 2 — Motor de Pixelación, Paletas y Web Worker (Fase 2)
```text
Implementa el motor de procesamiento de imágenes en `src/pixel-engine/` y conéctalo mediante un Web Worker para que la previsualización en `DualViewport.tsx` se actualice en tiempo real sin bloquear la interfaz.

Requisitos técnicos:
1. Crea `src/pixel-engine/resampler.ts` con escalado Nearest-Neighbor puro y ajuste de "Tamaño de Píxel Lógico" (factor de reducción entero o resolución objetivo) para convertir imágenes suaves o comprimidas en píxeles nítidos.
2. Crea `src/pixel-engine/quantizer.ts` con:
   - Algoritmo Median Cut para reducir la imagen a N colores (configurable de 2 a 64 colores).
   - Soporte para "Paleta Bloqueada": permitir cargar archivos de paleta `.gpl` (formato GIMP/Aseprite) o introducir una lista de colores HEX y mapear cada píxel al color más cercano (distancia euclidiana en espacio perceptual LAB o RGB ponderado).
3. Crea `src/pixel-engine/dithering.ts` con soporte para: Sin dithering, Bayer 2x2, Bayer 4x4 y Floyd-Steinberg, con un slider de intensidad (0% a 100%).
4. Crea `src/pixel-engine/pipeline.ts` y un Web Worker (`src/workers/pixelWorker.ts`) que reciba el ImageData original y los parámetros desde Zustand, procese los píxeles y devuelva el resultado al lienzo derecho de `DualViewport.tsx`.
5. Añade estos controles en un panel lateral derecho (`ControlSidebar.tsx`) con vista previa instantánea y botón para exportar el resultado como PNG sin compresión.
```

---

### Prompt 3 — Eliminación de Fondo y Limpieza de Halos (Fase 3)
```text
Amplía `src/pixel-engine/` añadiendo herramientas profesionales de limpieza de fondo y bordes para sprites y tilesets en `src/pixel-engine/background.ts`.

Requisitos técnicos:
1. Añade una herramienta Cuentagotas (Eyedropper) en el panel izquierdo de `DualViewport.tsx` para seleccionar el color de fondo directamente haciendo clic sobre la imagen original.
2. Implementa dos modos de eliminación de fondo en `background.ts`:
   - "Por Color Global": convierte a transparente (alpha = 0) todos los píxeles dentro de un umbral de tolerancia cromática (0 a 100).
   - "Flood-Fill desde los bordes": elimina el fondo conectado únicamente desde el perímetro exterior de la imagen para no borrar detalles internos que compartan color con el fondo.
3. Implementa un paso opcional de "Limpieza de Halos (De-fringing / Despeckle)" que elimine píxeles semitransparentes residuales en los bordes de la silueta y borre píxeles aislados de 1x1 sin vecinos del mismo color.
4. Dibuja un patrón de damero (checkerboard) sutil detrás de la imagen en el lienzo derecho para visualizar claramente las zonas transparentes.
```

---

### Prompt 4 — Generador y Deduplicador de Tilesets Modulares (Fase 4)
```text
Crea el módulo `src/pixel-engine/tilesetSlicer.ts` y su panel de configuración en la interfaz para extraer tilesets modulares limpios a partir de láminas de referencia.

Requisitos técnicos:
1. Permite activar el modo "Tileset" configurando: ancho y alto de celda (por defecto 64x64 px), margen exterior (margin X/Y) y espaciado entre celdas (spacing X/Y).
2. Implementa el corte automático de la imagen procesada en celdas individuales, con dos filtros activables:
   - "Ignorar tiles vacíos": descarta celdas que sean 100% transparentes.
   - "Eliminar duplicados": calcula un hash rápido de los píxeles RGBA de cada celda y conserva únicamente los tiles únicos.
3. Reempaqueta los tiles únicos resultantes en una hoja de tileset limpia (configurable en número de columnas, por ejemplo 8 columnas) para mostrarla en el panel derecho.
4. Añade un mini-previsualizador interactivo de encaje 3x3 donde el usuario pueda hacer clic en cualquier tile extraído y comprobar cómo encajan sus bordes al repetirse en mosaico.
```

---

### Prompt 5 — Cortador de Animaciones y Escritor Binario `.aseprite` (Fase 5)
```text
Implementa el módulo de animaciones y el exportador nativo al formato binario `.aseprite` sin depender de binarios externos.

Requisitos técnicos:
1. Crea `src/pixel-engine/animationSlicer.ts` y el componente `AnimationPreview.tsx`:
   - Permite dividir una tira o cuadrícula de sprites en N fotogramas (ej. 1 fila x 8 columnas).
   - Muestra un reproductor animado en bucle con control de FPS (1 a 24 FPS), botón Play/Pause, avance fotograma a fotograma, opción de Onion Skinning (ver fotograma anterior/siguiente semitransparente) y línea guía de suelo.
2. Crea `src/pixel-engine/asepriteWriter.ts` siguiendo la especificación oficial del formato binario `.aseprite`:
   - Escribe la cabecera principal de 128 bytes (magic number `0xA5E0`, 32 bpp RGBA) configurando en los bytes 34-41 el origen y tamaño de cuadrícula (`Grid Width` y `Grid Height`, por ejemplo 64x64) para que Aseprite abra el archivo con el grid calibrado.
   - Escribe el chunk de Paleta (`0x2019`) con los colores activos de la imagen.
   - Escribe el chunk de Capa (`0x2004`) y los chunks de Celda (`0x2005`) comprimidos con `zlib` (`deflate`).
   - Si el modo activo es "Tileset" o "Imagen", genera un `.aseprite` de 1 frame; si es "Animación", genera un `.aseprite` multi-frame con cada fotograma recortado en su propia celda temporal y duración según los FPS elegidos.
3. Añade un botón "Exportar .aseprite" en la barra superior y una opción en Ajustes para configurar la ruta del ejecutable local de Aseprite y abrir el archivo exportado automáticamente.
```

---

### Prompt 6 — Procesamiento por Lotes (Batch) y Presets JSON (Fase 6)
```text
Añade un sistema completo de procesamiento por lotes (Batch) y gestión de presets para convertir múltiples imágenes o carpetas completas de una sola vez.

Requisitos técnicos:
1. Crea un sistema de Presets en `src/store/useStudioStore.ts` que permita guardar toda la configuración actual (tamaño de píxel, paleta, dithering, eliminación de fondo, modo tileset/animación y dimensiones de grid) en archivos `.json` y cargarlos desde un desplegable.
2. Implementa `electron/workers/batchWorker.ts` usando `node:worker_threads` y el mismo motor `src/pixel-engine/` para procesar archivos en paralelo en segundo plano sin bloquear la UI.
3. Crea el modal `src/components/BatchModal.tsx` accesible desde la barra superior ("Procesar Lote"):
   - Permite añadir múltiples archivos o seleccionar una carpeta completa de entrada.
   - Permite elegir un Preset guardado (o usar la configuración actual).
   - Permite elegir carpeta de salida y formatos a generar simultáneamente: `.aseprite`, `.png` (hoja empaquetada), y/o fotogramas individuales PNG (`frame_01.png`, etc.).
   - Muestra una tabla con el estado de cada archivo (Pendiente, Procesando, Completado, Error), barra de progreso global y botón para cancelar el lote.
```