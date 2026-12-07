<p align="center">
  <img src="./logo.svg" alt="Orbit WorldBox" width="620">
</p>

# Orbit WorldBox

**Construye, explora y transforma tu propio sistema planetario.**

Orbit WorldBox es un simulador gravitatorio 2D de tipo sandbox desarrollado en HTML, CSS y JavaScript. Crea planetas, asteroides y satélites, modifica sus órbitas y observa cómo evolucionan mediante la gravedad, las colisiones y las capturas orbitales.

No hay una meta obligatoria: puedes construir sistemas estables o experimentar con el caos gravitatorio.

![HTML5](https://img.shields.io/badge/HTML5-Canvas-E34F26) ![JavaScript](https://img.shields.io/badge/JavaScript-ES6-F7DF1E) ![Plataforma](https://img.shields.io/badge/Plataforma-Navegador-426DA9)

## Índice

- [Modos de juego](#modos-de-juego)
- [Instalación](#instalación)
- [Guía de juego](#guía-de-juego)
- [Mecánicas de simulación](#mecánicas-de-simulación)
- [Guardado de partidas](#guardado-de-partidas)
- [Ajustes y rendimiento](#ajustes-y-rendimiento)
- [Estructura del proyecto](#estructura-del-proyecto)
- [Limitaciones](#limitaciones)

## Modos de juego

### Modo libre

Comienza con una estrella central y un planeta de demostración. Puedes añadir cuerpos, borrar los existentes y construir sistemas planetarios personalizados. Los nombres se generan automáticamente y pueden cambiar al producirse capturas orbitales.

### Sistema solar

Explora una representación interactiva del Sistema Solar con **28 cuerpos iniciales**, incluida la estrella. Todos los cuerpos móviles participan en la simulación; no son elementos decorativos.

| Grupo | Cuerpos iniciales |
| --- | --- |
| Estrella | Sol |
| Planetas | Mercurio, Venus, Tierra, Marte, Júpiter, Saturno, Urano y Neptuno |
| Planetas enanos | Ceres, Plutón, Haumea, Makemake y Eris |
| Candidatos a planeta enano | Orcus, Quaoar, Gonggong, Salacia y Sedna |
| Satélites naturales | Luna, Ío, Europa, Ganimedes, Calisto, Titán, Encélado, Titania y Tritón |

En este modo se conservan los nombres durante las capturas gravitatorias. Tritón comienza con una órbita retrógrada y Sedna con una órbita especialmente excéntrica. El límite espacial se amplía inicialmente a un mínimo de 12 000 unidades multiplicadas por la escala espacial.

> Las masas, los radios y las distancias están adaptados al juego. No se trata de una reproducción astronómica a escala real.

## Instalación

### Jugar en local

1. Descarga el repositorio mediante **Code → Download ZIP** en GitHub.
2. Descomprime los archivos en una carpeta.
3. Abre `index.html` con un navegador moderno.
4. Selecciona un modo de juego o carga una partida JSON.

No es necesario instalar dependencias ni compilar el proyecto.

### Servidor local (opcional)

Si tienes Python 3 instalado, puedes ejecutar este comando desde la carpeta que contiene `index.html`:

```bash
python -m http.server 8000
```

Abre <http://localhost:8000> en el navegador.

### Publicar con GitHub Pages

Sube los archivos del juego a la raíz del repositorio. En **Settings → Pages**, selecciona **Deploy from a branch**, elige la rama que contiene el juego y la carpeta `/ (root)`. Una vez publicado, utiliza la dirección que indique GitHub Pages.

## Guía de juego

### Controles

| Control | Acción |
| --- | --- |
| Clic izquierdo + arrastrar (Dibujar) | Define la posición y velocidad inicial de un cuerpo |
| Clic izquierdo (Órbita) | Crea un cuerpo con velocidad orbital circular automática |
| Clic izquierdo (Seleccionar) | Inspecciona un cuerpo y activa su seguimiento |
| Rueda del ratón | Cambia el tamaño del próximo cuerpo |
| Botón derecho + arrastrar | Desplaza la cámara y cancela el seguimiento |
| Botón derecho + rueda | Acerca o aleja la vista alrededor del cursor |
| Espacio | Pausa o reanuda la simulación |
| Escape | Cierra una ventana abierta o abre/cierra el menú de pausa |
| + / − (botones de interfaz) | Controla el zoom |
| Centrar | Centra la cámara en la estrella |

### Crear tu primer sistema

1. Entra en **Modo libre** y pausa la simulación si quieres preparar el escenario.
2. Selecciona **Órbita** y ajusta el tamaño con la rueda del ratón.
3. Pulsa en un punto separado de la estrella para crear un cuerpo en órbita.
4. Crea otros cuerpos a distintas distancias. Evita colocarlos demasiado juntos si buscas estabilidad.
5. Para experimentar con trayectorias personalizadas, utiliza **Dibujar**: mantén pulsado el botón izquierdo, arrastra para indicar la velocidad y suelta.
6. Reanuda la simulación y observa la evolución del sistema. Usa **Seleccionar** para consultar las estadísticas de un cuerpo.

La herramienta Órbita puede crear satélites alrededor de un planeta cuando el punto está dentro de su zona de influencia. Una órbita inicialmente circular no garantiza estabilidad futura.

### Capas visuales

| Capa | Función |
| --- | --- |
| Órbitas | Muestra las elipses orbitales estimadas |
| Vectores | Representa la dirección y magnitud de la velocidad |
| Predicción | Anticipa la trayectoria al crear un cuerpo manualmente |
| Llamaradas | Controla la visualización de los pulsos solares |
| Límite | Muestra el círculo de escape del sistema |

### Ventanas de información

- **Info:** ayuda integrada y resumen de las reglas físicas.
- **Sistema:** esquema de la estrella, planetas y satélites.
- **Cuerpos:** listado de objetos y sus datos orbitales.
- **Registro:** historial de acontecimientos del sistema, con opción de descarga.
- **Ajustes de simulación:** configuración avanzada del motor físico.

La ficha de un cuerpo muestra masa, radio, posición, velocidad, distancias, excentricidad y revoluciones orbitales, entre otras estadísticas.

### Control del tiempo

Utiliza los botones **1×, 2× y 4×** para modificar la velocidad de simulación. **Pausa** detiene la evolución física. **Reiniciar** recrea el escenario inicial del modo actual y **Borrar** elimina los cuerpos móviles. Guarda antes de realizar cambios que quieras poder recuperar.

## Mecánicas de simulación

- **Gravedad:** atracción mutua entre cuerpos móviles y atracción de la estrella central fija, con suavizado numérico a corta distancia.
- **Colisiones:** los cuerpos pueden fusionarse, sumando masa y conservando el momento lineal según las reglas del motor.
- **Capturas orbitales:** un cuerpo puede convertirse en satélite de otro si cumple las condiciones de distancia, velocidad y estabilidad.
- **Jerarquías:** se permiten lunas y sublunas según la configuración.
- **Anillos:** los cuerpos pequeños pueden experimentar ayudas de cohesión y circularización orbital.
- **Llamaradas:** la estrella emite pulsos periódicos aleatorios y al absorber cuerpos; estos pueden modificar sus órbitas.
- **Escape:** los cuerpos que superan el límite espacial se eliminan de la simulación.

El motor ofrece integración Velocity Verlet y Euler semiimplícito, paso físico fijo de 1/60 de segundo simulado y subpasos adaptativos.

## Guardado de partidas

1. Pulsa **Escape** hasta abrir el menú de pausa.
2. Selecciona **Guardar partida**.
3. Si el navegador permite elegir carpetas, selecciona la carpeta del juego o directamente `saves/`.
4. Si no admite esa función, se descargará un archivo JSON que puedes mover manualmente a `saves/`.

Para recuperar una partida, selecciona **Cargar partida** desde el menú principal o el menú de pausa y abre el archivo `.json` correspondiente.

El guardado incluye el modo de juego, la estrella, los cuerpos y sus relaciones orbitales, las velocidades, estadísticas, configuración, cámara, capas visuales, llamaradas y registro histórico.

> El navegador requiere autorización para escribir en el sistema de archivos local. No hay guardado automático en un servidor. Volver al menú principal sin guardar puede provocar la pérdida de los cambios.

## Ajustes y rendimiento

Los ajustes permiten modificar parámetros como la escala espacial, el límite de escape, el máximo de cuerpos, el integrador, los subpasos, las capturas y las llamaradas. El límite predeterminado es de 240 cuerpos móviles.

### Optimizaciones implementadas

- Evaluación gravitatoria por parejas, evitando calcular dos veces la misma distancia.
- Reutilización de aceleraciones entre subpasos de Verlet.
- Cuadrícula espacial para colisiones y búsquedas locales.
- Caché de texturas planetarias y del fondo.
- Nivel de detalle gráfico adaptativo según el zoom.
- Descarte de elementos gráficos fuera de pantalla.
- Trazado de órbitas mediante elipses nativas de Canvas.

Para mejorar la fluidez, reduce la velocidad a 1×, limita el número de cuerpos y desactiva capas visuales innecesarias, especialmente la predicción orbital. No se han establecido todavía cifras de rendimiento verificadas.

## Estructura del proyecto

```text
Orbit-WorldBox/
├── index.html    # Menú principal e interfaz del juego
├── style.css     # Estilos y diseño visual
├── script.js     # Motor físico, renderizado y controles
├── fondo.js      # Fondo espacial y caché gráfica
├── nombres.js    # Catálogos de nombres
├── menu.js       # Modos de juego, pausa y guardado JSON
├── logo.svg      # Logotipo vectorial
├── saves/        # Carpeta local de partidas
└── README.md     # Documentación
```

**Tecnologías:** HTML5, Canvas 2D, CSS, JavaScript, SVG, JSON y almacenamiento local del navegador para los ajustes.

## Limitaciones

- Es un sandbox inspirado en la física orbital, no un simulador científico: incluye ayudas artificiales de estabilidad y proporciones adaptadas.
- La predicción orbital es aproximada y no anticipa todos los eventos, como las fusiones o llamaradas aleatorias.
- La gravedad por parejas sigue teniendo complejidad cuadrática; el rendimiento depende del número de cuerpos y del equipo.
- Los controles están diseñados principalmente para teclado y ratón.
- La estabilidad orbital a largo plazo y el rendimiento en distintos navegadores requieren pruebas adicionales.

---

<p align="center"><strong>Orbit WorldBox</strong> · Crea tu universo, observa su evolución.</p>
