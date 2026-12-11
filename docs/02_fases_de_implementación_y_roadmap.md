# 02. Plan de Implementación por Fases — PixelForge Studio

Este roadmap está estructurado en **6 fases incrementales**. Al finalizar cada fase dispondrás de una versión funcional y verificable de la aplicación antes de añadir la siguiente capa de complejidad.

---

## Fase 1: Cimiento Electron + React + Vite y Doble Pantalla Sincronizada
**Objetivo:** Disponer de la aplicación de escritorio operativa con carga de imágenes y comparación visual en tiempo real.

* **Tareas técnicas:**
  * Inicializar proyecto con `electron-vite`, React, TypeScript y Tailwind CSS.
  * Configurar comunicación IPC segura (`preload.ts`) para abrir archivos PNG/JPG/WebP mediante diálogo nativo o *drag & drop*.
  * Construir `DualViewport.tsx`: dos lienzos lado a lado con **zoom sincronizado**, **desplazamiento (pan) sincronizado**, rejilla visual configurable (`16×16`, `32×32`, `64×64` con *offset* X/Y) y modo comparador tipo cortina (*split-view*).
* **Criterio de verificación:** Puedes cargar una lámina de tiles o sprites de *Contestania*, hacer zoom al 800% con píxeles nítidos (`pixelated`), activar la rejilla de `64×64` y desplazar ambas vistas simultáneamente sin lag.

---

## Fase 2: Motor de Pixelación, Reducción de Color y Paletas
**Objetivo:** Transformar imágenes suaves o comprimidas en pixel art nítido con paletas controladas en tiempo real.

* **Tareas técnicas:**
  * **Pre-procesamiento de color y luz:** Controles de Brillo, Contraste, Saturación y Nitidez (*Sharpen*) aplicados antes del reescalado y cuantización.
  * Implementar escalado **Nearest-Neighbor**, ajuste de **tamaño de píxel lógico** y **detección automática (*Auto Grid / Pixel Snap*)** para estimar el tamaño de píxel predominante y el *offset* X/Y óptimo en imágenes reescaladas o generadas por IA.
  * Implementar cuantización de color (**Median Cut** y **K-Means**) en espacio perceptual (**CIELAB / Oklab**) además de RGB euclídeo, con selector de número máximo de colores (4, 8, 16, 32, 64) y control de alfa duro (*Alpha Cutoff*).
  * Añadir **bloqueo de paleta** y ***Palette Swapping***: cargar paletas personalizadas (`.gpl` o lista HEX) para forzar que todos los tilesets de un bioma compartan exactamente los mismos colores, o intercambiar la paleta de una imagen ya cuantizada respetando sus índices.
  * Añadir algoritmos de **Dithering** opcionales (Ninguno, Bayer 2×2, Bayer 4×4, Floyd-Steinberg) con control de intensidad.
  * Añadir **comparador de variantes (*Snapshots*)**: fijar 2-3 configuraciones temporales en memoria para alternar rápidamente entre ellas y comparar resultados antes de exportar.
  * Ejecutar el *pipeline* dentro de un **Web Worker** para mantener la UI fluida a 60 FPS mientras se mueven los *sliders*.
* **Criterio de verificación:** Al mover los controles de tamaño de píxel, paleta y *dithering*, el panel derecho actualiza el resultado en menos de 100 ms y elimina los artefactos de compresión JPEG.

---

## Fase 3: Eliminación de Fondo y Limpieza de Bordes (Edge Cleanup)
**Objetivo:** Preparar sprites y props con transparencia real sin halos oscuros ni píxeles sucios.

* **Tareas técnicas:**
  * **Selector de color clave (Eyedropper):** Clic en el lienzo izquierdo para capturar el color de fondo (ej. `#182329`) con control de tolerancia cromática.
  * **Modo Flood-Fill desde bordes:** Elimina el fondo únicamente desde el exterior de la silueta, protegiendo píxeles internos del mismo color (como ojos o sombras internas).
  * **Limpieza de halos / De-fringing:** Erosión selectiva de bordes semitransparentes y eliminación de píxeles huérfanos aislados (*despeckle*).
  * **Contorno automático (*Auto-Outline*):** Generación opcional de un borde de 1 px (negro, color personalizado o tono oscuro derivado de la paleta) alrededor de la silueta recortada, con selector de conectividad (4 u 8 direcciones).
  * **Retoque rápido de píxeles (*Quick Touch-up*):** Herramientas básicas sobre el lienzo derecho (Lápiz 1 px, Borrador, Cuentagotas y Deshacer/Rehacer con `Ctrl+Z`) para corregir píxeles sueltos sin salir de la aplicación.
* **Criterio de verificación:** Al cargar la lámina de *Props y Fauna* o el sprite de *Kárkaros*, el fondo oscuro desaparece dejando siluetas limpias y recortadas sobre patrón de damero transparente.

---

## Fase 4: Generador de Tilesets Modulares y Deduplicación
**Objetivo:** Extraer tiles limpios de `64×64` listos para importar en motores como Godot, Unity o GameMaker.

* **Tareas técnicas:**
  * **Slicer de cuadrícula (`64×64`):** Recorta automáticamente la imagen procesada en celdas individuales respetando márgenes y espaciado (*padding/spacing*).
  * **Filtro inteligente de tiles:** Descarta automáticamente celdas 100% transparentes y detecta **tiles duplicados** comparando el *hash* SHA-256/FNV-1a de sus píxeles.
  * **Empaquetado, vista de encaje (*Tileable Preview*) y metadatos:** Reorganiza los tiles únicos en una hoja compacta (ej. 8 columnas), ofrece un previsualizador $3\times3$ para comprobar cómo encajan los bordes entre sí y exporta opcionalmente un archivo `.json` con las coordenadas, dimensiones e índices de tiles únicos para motores de juego (Godot, Unity, Phaser).
* **Criterio de verificación:** De una lámina completa con espacios vacíos y bloques repetidos, la app extrae únicamente los tiles únicos de `64×64` alineados a la cuadrícula exacta.

---

## Fase 5: Cortador de Animaciones y Exportador Binario `.aseprite`
**Objetivo:** Convertir tiras de fotogramas en animaciones verificadas y generar archivos `.aseprite` nativos.

* **Tareas técnicas:**
  * **Divisor de tiras de animación y alineación automática:** Permite indicar filas/columnas (ej. `1×8` para los 8 fotogramas de *Idle* o *Run*), incluye **auto-recorte (*Trim*) y alineación por centro de gravedad / pivote** (suelo *bottom-center* o centro geométrico) mediante detección del *bounding box* de cada fotograma, y muestra un **reproductor en tiempo real** con control de FPS, cebolla (*onion skinning*) y guía de suelo para verificar que el personaje no "tiembla".
  * **Serializador `.aseprite` (`asepriteWriter.ts`):**
    * Escribe cabecera oficial de 128 bytes con **Grid Width = 64** y **Grid Height = 64** preconfigurados.
    * Genera múltiples *frames* (`0xF1FA`) cuando el modo es *Animación*, o un único *frame* con capas separadas cuando el modo es *Tileset*.
    * Incrusta el *chunk* de paleta (`0x2019`) con los colores exactos del proyecto.
  * **Exportación de metadatos de animación (`.json`):** Genera opcionalmente un JSON compatible (formato Aseprite JSON / Godot / Unity / Phaser) con etiquetas de animación (*Idle*, *Run*), duración de *frames* y punto de pivote.
  * **Botón "Abrir en Aseprite":** Lanza el ejecutable local de Aseprite con el archivo recién creado si está configurado.
* **Criterio de verificación:** Al exportar la tira de 8 fotogramas de *Kárkaros corriendo* y abrir el `.aseprite` resultante en Aseprite, se abre directamente como una animación de 8 frames con fondo transparente, paleta cargada y rejilla de `64×64` activa.

---

## Fase 6: Procesamiento por Lotes (Batch) y Gestor de Presets
**Objetivo:** Automatizar la conversión de decenas de láminas y sprites con un solo clic.

* **Tareas técnicas:**
  * **Sistema de Presets JSON:** Guardar y cargar configuraciones completas (ej. `Contestania_Tiles_64x64.json`, `Contestania_Anim_8f.json`).
  * **Gestor de Cola Batch (`BatchModal.tsx`):** Seleccionar múltiples archivos o una carpeta entera, elegir carpeta de destino, formatos de salida (`.aseprite`, `.png` limpio, o ambos) y ejecutar el procesamiento en paralelo mediante `worker_threads` con barra de progreso, registro de errores y cancelación segura.
* **Criterio de verificación:** Seleccionas las 21 láminas de las 7 fases de *Contestania* en una sola carpeta, aplicas el preset `64×64`, pulsas *Procesar Lote* y en segundos obtienes todos los `.png` limpios y `.aseprite` listos en la carpeta de salida.