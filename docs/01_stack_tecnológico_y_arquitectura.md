# 01. Stack Tecnológico y Arquitectura — PixelForge Studio (Electron + React + Vite)

## 1. Visión General del Proyecto

Aplicación de escritorio multiplataforma diseñada para transformar ilustraciones, hojas de referencia y tiras de sprites en activos de **pixel art listos para producción en videojuegos** (tilesets modulares, fondos parallax y secuencias animadas), con **previsualización comparativa en doble pantalla**, **procesamiento por lotes (batch)** y **exportación directa a `.aseprite` y `.png`**.

---

## 2. Stack Tecnológico Principal

### 2.1. Núcleo de Escritorio y Frontend

| Capa                      | Tecnología                      | Justificación Técnica                                                                                                                                                      |
| :------------------------ | :------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Runtime de Escritorio** | **Electron (v33+)**             | Acceso nativo al sistema de archivos (`fs`), diálogos del sistema, arrastrar y soltar carpetas completas y ejecución de procesos paralelos sin restricciones de navegador. |
| **Bundler y Dev Server**  | **Vite + `electron-vite`**      | Compilación ultrarrápida con HMR para el _renderer_ (React) y empaquetado limpio para los procesos `main` y `preload`.                                                     |
| **Interfaz de Usuario**   | **React 19 + TypeScript**       | Tipado estricto indispensable para manipular buffers de píxeles (`Uint8ClampedArray`), metadatos de rejillas (`64×64`) y estructuras binarias `.aseprite`.                 |
| **Estilos e Iconografía** | **Tailwind CSS + Lucide React** | Interfaz oscura de bajo contraste (estilo estudio de arte/Aseprite) para no distorsionar la percepción cromática del usuario.                                              |
| **Gestión de Estado**     | **Zustand**                     | Estado global ligero y de alto rendimiento para sincronizar zoom, _pan_, herramientas activas y colas de procesamiento por lotes sin re-renders innecesarios.              |

### 2.2. Motor de Procesamiento de Imagen y Pixel Art

| Módulo                     | Tecnología                                            | Función                                                                                                                                               |
| :------------------------- | :---------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Renderizado en Canvas**  | **HTML5 Canvas 2D (`imageSmoothingEnabled = false`)** | Visualización _pixel-perfect_ (`image-rendering: pixelated`) en la doble pantalla sin interpolación borrosa.                                          |
| **Hilos de Procesamiento** | **Web Workers (UI) + Node `worker_threads` (Batch)**  | Evita que el cuantizado de color, el _dithering_ o la eliminación de fondo congelen la interfaz al procesar imágenes grandes o lotes de 50+ archivos. |
| **Decodificación / PNG**   | **`pngjs` + `sharp` (o `jimp` puro JS)**              | Lectura y escritura de PNG sin pérdida (`lossless`) preservando canal alfa exacto.                                                                    |
| **Compresión Binaria**     | **`pako` / `node:zlib`**                              | Compresión `DEFLATE` requerida por la especificación oficial de Aseprite para los _chunks_ de imagen (`0x2005`).                                      |

---

## 3. Relación con el Repositorio Oficial de Aseprite (`aseprite/aseprite`)

### 3.1. Qué NO se utiliza del repositorio

- **No se forkea ni se compila el código fuente C++ de Aseprite:** El repositorio oficial (`aseprite/aseprite`) se distribuye bajo su propia licencia **EULA** (no es software libre GPL/MIT en su núcleo completo) y requiere compilar C++ con CMake y `laf`. Incluir código C++ de Aseprite comprometería la distribución de nuestra app.

### 3.2. Qué SÍ se aprovecha del repositorio oficial

1. **Especificación Oficial del Formato Binario (`docs/ase-file-specs.md`):**
   - Se implementa un **escritor binario `.aseprite` propio en TypeScript** siguiendo fielmente la estructura pública de Aseprite:
     - Cabecera de 128 bytes (`Magic Number 0xA5E0`), configurando directamente `Grid X/Y` y `Grid Width/Height` (ej. `64×64 px`) para que al abrir el archivo en Aseprite la rejilla ya venga activada y calibrada.
     - _Chunks_ de Paleta (`0x2019`), Capas (`0x2004`), Celdas comprimidas (`0x2005`) y Etiquetas de Animación (`0x2018`) para separar _Idle_, _Run_, etc.
2. **Integración Opcional con la CLI y Scripting Lua de Aseprite:**
   - Si el usuario tiene Aseprite instalado en su equipo y configura su ruta en _Ajustes_, la aplicación puede lanzar Aseprite en modo _headless_ (`aseprite -b`) o abrir directamente el archivo recién exportado para edición fina.
3. **Compatibilidad con Paletas `.gpl` (GIMP/Aseprite Palette):**
   - Importación y exportación de paletas estándar compatibles con Aseprite para reutilizar las paletas de biomas (ej. _La Illeta_, _La Serreta_, _Ilici_).

---

## 4. Arquitectura de Carpetas del Proyecto

```text
pixelforge-studio/
├── electron/
│   ├── main.ts                  # Proceso principal, ventanas, IPC y diálogos nativos
│   ├── preload.ts               # Puente seguro contextBridge (fs, batch, export)
│   └── workers/
│       └── batchWorker.ts       # Procesamiento paralelo de carpetas en Node
├── src/
│   ├── pixel-engine/            # Motor puro en TypeScript (sin dependencias de UI)
│   │   ├── pipeline.ts          # Orquestador de filtros sobre ImageData
│   │   ├── resampler.ts         # Escalado Nearest-Neighbor y snap a píxel lógico
│   │   ├── quantizer.ts         # Reducción de color (Median Cut / K-Means) y paletas
│   │   ├── dithering.ts         # Matriz Bayer ordenada y Floyd-Steinberg
│   │   ├── background.ts        # Chroma key, flood-fill desde bordes y limpieza de halos
│   │   ├── tilesetSlicer.ts     # Corte 64x64, deduplicación por hash y empaquetado
│   │   ├── animationSlicer.ts   # División en N fotogramas y alineación de pivote
│   │   └── asepriteWriter.ts    # Serializador binario .aseprite (128B header + chunks)
│   ├── components/
│   │   ├── DualViewport.tsx     # Doble pantalla sincronizada (Original vs Pixel Art)
│   │   ├── ControlSidebar.tsx   # Parámetros en tiempo real y gestión de paletas
│   │   ├── AnimationPreview.tsx # Reproductor en bucle con FPS y onion-skinning
│   │   └── BatchModal.tsx       # Cola de procesamiento por lotes y presets JSON
│   ├── store/
│   │   └── useStudioStore.ts    # Estado global con Zustand
│   └── App.tsx
└── package.json
```
