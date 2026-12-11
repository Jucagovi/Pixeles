# Pixeles

**Pixeles** es una aplicación de escritorio multiplataforma diseñada para transformar fotografías, ilustraciones, hojas de referencia y tiras de *sprites* en activos de **pixel art listos para producción en videojuegos** (tilesets modulares, props sueltos, fondos *parallax* y secuencias animadas), con previsualización comparativa en tiempo real, procesamiento por lotes (*batch*) y exportación directa a `.png`, `.json`, `.gpl` y `.aseprite`.

---

## Stack Tecnológico

| Capa | Tecnología | Uso en el proyecto |
| :--- | :--- | :--- |
| **Runtime de Escritorio** | **Electron (`^35.0.0`)** | Ventana nativa, diálogos del sistema, acceso seguro a archivos (`fs`), *drag & drop* y lanzamiento de Aseprite. |
| **Bundler y Dev Server** | **Vite + `electron-vite` (`^3.1.0`)** | Compilación con HMR para el *renderer* y empaquetado de `main`, `preload` y `batchWorker`. |
| **Interfaz de Usuario** | **React (`^19.1.0`) + TypeScript (`^5.8.3`)** | UI reactiva con tipado estricto sobre buffers de píxeles (`Uint8ClampedArray`). |
| **Estilos e Iconografía** | **Tailwind CSS (`^4.1.8`) + Lucide React (`^0.511.0`)** | Tema oscuro de bajo contraste estilo estudio de arte con barras laterales redimensionables. |
| **Gestión de Estado** | **Zustand (`^5.0.5`)** | Sincronización de zoom, *pan*, herramientas de retoque, historial y parámetros del motor. |
| **Renderizado y Concurrencia** | **HTML5 Canvas 2D + Web Workers + Node `worker_threads`** | Renderizado *pixel-perfect* (`imageSmoothingEnabled = false`) y procesamiento paralelo sin bloquear la UI. |
| **Codificación y Compresión** | **`pako` (`^3.0.3`) + `pngjs` (`^7.0.0`)** | Compresión `DEFLATE` para *chunks* binarios `.aseprite` y lectura/escritura PNG sin pérdida en *batch*. |

---

## Características Implementadas

### 1. Visor Comparativo Sincronizado (`DualViewport`)
- Carga de imágenes **PNG, JPG y WebP** mediante diálogo nativo o *drag & drop*.
- **Doble pantalla sincronizada** (*Lado a lado*) y **Comparador tipo cortina** (*Split-View* arrastrable).
- Zoom centrado en el cursor (`25%` a `3200%`), *presets* rápidos (`100%`–`1600%`, *Ajustar*) y *pan* sincronizado a 60 FPS.
- Rejilla visual configurable (`16×16`, `32×32`, `64×64`), con `Offset X/Y`, opacidad, color y selector de escala en **píxeles lógicos** o **píxeles fuente (1:1)**.
- Patrón de damero para distinguir transparencias.
- **Exportación rápida** directa desde la barra superior a `.png` y `.aseprite` con escalado limpio (`1×`, `2×`, `4×`, `2× EPX`, `4× EPX` / *Scale2x*).

### 2. Motor de Pixelación, Color y Paletas (`pixel-engine`)
- **Pre-procesamiento previo a pixelar:** escala previa (`25%–200%`), brillo, contraste, saturación y nitidez (*Sharpen* 3×3).
- **Pixelación y *Auto Grid / Pixel Snap*:** muestreo *Nearest-Neighbor* al tamaño de píxel lógico (`1–24 px`) con `Offset X/Y`, detección automática de rejilla mediante análisis de gradientes y umbral de alfa duro (*Alpha Cutoff*).
- **Cuantización perceptual:** algoritmos **Median Cut** y **K-Means** operando en espacio **Oklab**, **CIELAB** o **RGB**, con `4, 8, 16, 32, 64, 128` colores y modo **Mantener paleta original**.
- **Gestión y edición de paletas:**
  - Paletas integradas (*PICO-8*, *Endesga 32*, *GameBoy DMG*, *Resurrect 64*).
  - Importación y **exportación de paletas `.gpl`** (GIMP / Aseprite) y entrada por lista **HEX**.
  - **Bloqueo de paleta**, editor rápido de colores individuales, generador de **rampas de 5 tonos** (sombras y luces) e intercambio por índice (*Palette Swap*).
- **Dithering:** Ninguno, **Bayer 2×2**, **Bayer 4×4** y **Floyd-Steinberg** con control de intensidad (`0–100%`).
- **Comparador de variantes (*Snapshots*):** 3 *slots* (`V1`, `V2`, `V3`) para guardar y alternar configuraciones al instante.

### 3. Eliminación de Fondo, Bordes, Sombras y Retoque Rápido
- **Eliminación de fondo:** cuentagotas directo sobre el lienzo original, modo **Flood-Fill desde bordes** (protege píxeles internos) o **Global (Chroma Key)** con tolerancia fina (`0–20%`, paso `0.5%`).
- **Limpieza de bordes:** *De-fringing* (erosión selectiva de halos) y *Despeckle* (eliminación de píxeles huérfanos aislados).
- **Contorno automático (*Auto-Outline*):** borde de 1 px en conectividad de 4 u 8 direcciones (negro, oscuro de paleta o color personalizado).
- **Sombras y Reflejos:** generador automático de **sombra de suelo elíptica** y **reflejo invertido para agua/hielo** con ondulación opcional.
- **Retoque rápido sobre el lienzo:**
  - Herramientas: **Lápiz**, **Goma**, **Bote de pintura (Relleno)**, **Varita mágica**, **Selector por color** (con tolerancia y `Shift+clic`), **Cuentagotas** y **Mover (`Espacio`)**.
  - Tamaño de pincel (`1–4 px`), paleta rápida de 1 clic, acciones sobre selección (`Borrar / Supr`, `Rellenar`, `Invertir`, `Quitar / Esc`) e historial **Deshacer/Rehacer** (`Ctrl+Z` / `Ctrl+Y`).

### 4. Generador de Tilesets Modulares y Animación de Tiles (`TilesetModal`)
- Ventana amplia y redimensionable con panel lateral ajustable y visor con zoom por rueda del ratón y *pan* con botón central.
- **Modo Cuadrícula (Auto):** corte configurable (`16×16`, `32×32`, `64×64` o libre) sincronizado con el `Offset` de la rejilla, márgenes, espaciado, descarte de celdas vacías y **deduplicación por hash FNV-1a de 64 bits**.
- **Modo Manual (A mano):** captura con **Marco fijo** o **Rectángulo libre**, selección flotante con **8 vértices arrastrables**, ajuste fino con flechas del teclado y confirmación con `Enter`.
- **Previsualizador *Encaje 3×3*** y **Mini-editor *Mapa 8×8*** (clic izquierdo pinta, clic derecho borra, con exportación a `.png`).
- **Sugeridor y Generador de Animación por Tile:** analiza el tile seleccionado y sugiere automáticamente efectos *seamless* respetando su paleta (**Agua / Oleaje**, **Cascada**, **Corriente X**, **Lava / Fuego**, **Brisa unidireccional**, **Brisa bidireccional**, **Bandera / Algas**, **Respiración**, **Parpadeo**, **Vibración**, **Destello**, **Flotación**), con control de **Inicio Y (%)**, **Fin Y (%)**, **Amplitud (px)**, **Destellos (%)**, **Dirección**, **Frames** y **FPS**, previsualizable en vivo sobre el 3×3 y exportable a `.png` o `.aseprite`.

### 5. Detector Automático de Props Sueltos (`PropsModal`)
- Detecta objetos independientes por islas de opacidad (*Auto-Slice*), con control de **área mínima**, **distancia de fusión** y **padding**.
- Permite incluir/excluir props con un clic y exportar **PNGs individuales** o un **Atlas PNG + JSON**.

### 6. Cortador de Animaciones y Exportador Binario `.aseprite` (`AnimationModal`)
- División de tiras por filas/columnas, márgenes, espaciado y omisión de *frames* vacíos.
- **Auto-recorte y alineación por pivote** (*Suelo Bottom-Center* / centro de masa o *Centro geométrico*).
- Reproductor en tiempo real con **FPS (`1–30`)**, paso a paso, **Onion Skinning** y guía de suelo/centro.
- Editor de etiquetas de animación (*Tags* con dirección *Forward*, *Reverse*, *Ping-Pong*).
- **Serializador binario `.aseprite` propio** (sin dependencias C++): cabecera de 128 bytes (`0xA5E0`), rejilla preconfigurada, paleta (`0x2019`), capas (`0x2004`), etiquetas (`0x2018`), *frames* (`0xF1FA`) y celdas comprimidas con `DEFLATE` (`0x2005`).
- Botón **"Abrir en Aseprite"** con autodetección o ruta configurable al ejecutable local.

### 7. Generador de Fondos Parallax (`ParallaxModal`)
- **Editor gráfico 2D de capas:** ajusta cada capa directamente sobre la imagen arrastrando sus **8 vértices** (`Inicio X/Y %` – `Fin X/Y %`), añade nuevas franjas o importa imágenes externas procesadas con la paleta del proyecto.
- **Simulador de cámara a 60 FPS:** *auto-scroll*, velocidad configurable, control manual de cámara, color de cielo y zoom.
- **Seamless horizontal** (*Crossfade* o *Espejo* en bordes) y **tinte atmosférico** opcional cuantizado a la paleta.
- Exportación a **`.aseprite` multicapa**, carpeta de **PNGs individuales** y **metadatos `.json`**.

### 8. Procesamiento por Lotes y Presets JSON (`BatchModal`)
- Guardado y carga de **Presets `.json`** con toda la configuración del estudio y de exportación.
- Selección de múltiples archivos o carpetas enteras, procesamiento paralelo mediante **`worker_threads` de Node**, barra de progreso en tiempo real, registro de resultados y cancelación segura.

---

## Estructura del Proyecto

```text
pixeles/
├── electron/
│   ├── main.ts                  # Proceso principal, ventanas, IPC, Batch y Aseprite CLI
│   ├── preload.ts               # Puente seguro contextBridge
│   └── workers/
│       └── batchWorker.ts       # Procesamiento paralelo por lotes en Node
├── src/
│   ├── pixel-engine/            # Motor puro en TypeScript (sin dependencias de DOM)
│   │   ├── animationSlicer.ts   # Corte de tiras, trim, pivote y metadatos JSON
│   │   ├── asepriteWriter.ts    # Serializador binario .aseprite (128B + chunks)
│   │   ├── background.ts        # Flood-fill, chroma key, de-fringe, despeckle, outline
│   │   ├── colorSpace.ts        # Conversiones Oklab, CIELAB y RGB
│   │   ├── dithering.ts         # Bayer 2x2, Bayer 4x4 y Floyd-Steinberg
│   │   ├── effects.ts           # Sombra de suelo, reflejo de agua y Scale2x/EPX
│   │   ├── palettes.ts          # Parser/exportador .gpl, HEX y rampas de color
│   │   ├── parallaxBuilder.ts   # Extracción de capas, seamless y tinte atmosférico
│   │   ├── pipeline.ts          # Orquestador del flujo de procesado
│   │   ├── preprocess.ts        # Escala previa, brillo, contraste, saturación y sharpen
│   │   ├── presets.ts           # Serialización y carga de presets JSON
│   │   ├── propSlicer.ts        # Detección de islas y empaquetador de Atlas
│   │   ├── quantizer.ts         # Median Cut, K-Means y Palette Swapping
│   │   ├── resampler.ts         # Nearest-Neighbor y Auto Grid / Pixel Snap
│   │   ├── tileAnimator.ts      # Análisis y generación procedural de animaciones de tiles
│   │   ├── tilesetSlicer.ts     # Corte, deduplicación FNV-1a 64-bit y empaquetado
│   │   └── types.ts             # Tipos base del motor
│   ├── components/
│   │   ├── AnimationModal.tsx   # Cortador de animaciones y reproductor
│   │   ├── BatchModal.tsx       # Cola batch y presets JSON
│   │   ├── ControlSidebar.tsx   # Inspector lateral redimensionable
│   │   ├── DualViewport.tsx     # Doble pantalla sincronizada y exportación rápida
│   │   ├── ParallaxModal.tsx    # Editor gráfico y simulador de fondos parallax
│   │   ├── PropsModal.tsx       # Detector de props sueltos y atlas
│   │   └── TilesetModal.tsx     # Generador de tilesets, mapa 8x8 y animador de tiles
│   ├── hooks/
│   │   └── usePixelWorker.ts    # Comunicación con el Web Worker de UI
│   ├── store/
│   │   └── useStudioStore.ts    # Estado global con Zustand
│   ├── utils/
│   │   ├── exportFiles.ts       # Utilidades de guardado PNG / JSON / binario
│   │   └── imageLoader.ts       # Carga desde IPC y drag & drop
│   └── App.tsx
└── package.json
```

---

## Instalación y Uso

### Requisitos previos
- **Node.js** (v20 o superior recomendado) y **npm**.

### Instalación de dependencias
```bash
npm install
```

### Ejecutar en modo desarrollo
```bash
npm run dev
```
*(Nota en Linux: el script `dev` incluye `-- --no-sandbox` para evitar restricciones del sandbox SUID de `chrome-sandbox` en instalaciones locales).*

### Verificar tipos y compilar para producción
```bash
npm run typecheck
npm run build
```

### Previsualizar compilación de producción
```bash
npm run preview
```
