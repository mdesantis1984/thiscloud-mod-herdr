# MCP Servers, Integraciones y Proveedores

[Documentación](../README.md) · [Guía inicial](../getting-started.md) · [Inicio](../../README.md)

Conectá herramientas externas (bases de datos, navegador, GitHub, APIs) y administrá tus cuentas de IA desde pantallas claras, sin editar JSON a mano ni reiniciar Herdr.

<table>
  <tr>
    <td width="50%">
      <img src="../assets/screenshots/mcp-and-integrations.png" width="100%" alt="Panel de MCP Servers con toggles por sesión y reconexión inline">
      <br><strong>MCP Servers por sesión y global</strong>
    </td>
    <td width="50%">
      <img src="../assets/screenshots/integrations-modules.png" width="100%" alt="Card de Integraciones con íconos oficiales de marca">
      <br><strong>Integraciones con íconos oficiales</strong>
    </td>
  </tr>
</table>

## 1. MCP Servers (`thiscloud-herdr-mcp.js`)

Los servidores **MCP** (*Model Context Protocol*) le dan superpoderes a tu asistente (como navegar páginas web, leer documentación o consultar tus servicios).

- **Control por sesión vs Global**: usá las pestañas **`Esta sesión`** y **`Global`** para prender o apagar un servidor solo en la conversación actual, o activar/desactivar su estado global sin borrar su configuración.
- **Filtros rápidos**: buscá por nombre o filtrá entre `Todos`, `Activos`, `Inactivos` y `Sesión`, con indicador de **`Auto-codemode`** para ahorrar tokens.
- **Reconexión sin caché en 1 clic (`↻`)**: si cambiaste una API key, renovaste un token o actualizaste un servidor MCP, tocá el botón de recarga directamente en la fila. Limpia la caché de configuración y credenciales y reconecta al instante **sin cerrar ni reiniciar Herdr**.
- **Inspector de herramientas**: tocá un servidor para ver todas las herramientas que ofrece, probar su estado o moverlo entre Global y Sesión.

## 2. Integraciones (`Integrations`)

- Muestra en un vistazo el modo de permisos activo, **Engram** (memoria persistente), **GitHub CLI** y todos los proveedores o puentes CLI detectados en tu equipo, siempre con su **ícono oficial de marca**.
- **Inicio de sesión directo**: si algún puente CLI o proveedor detecta que tu sesión venció o falta iniciar sesión, aparece automáticamente un botón compacto de login en esa misma fila para autenticarte al instante.

## 3. Proveedores (`Proveedores` en el Activity Rail)

- **Agnóstico de puentes y proveedores**: funciona con **Anthropic / Claude**, **OpenAI / Codex**, **Google / Gemini**, **Antigravity CLI**, **OpenCode** y cualquier otro proveedor o puente compatible con Pi/Gentle Shell que elijas usar. Si un puente opcional no está instalado en tu PC, simplemente no aparece.
- Organiza tus cuentas en tres bloques claros: **Conectados**, **Bridges CLI** y **Claves de API / Suscripciones**, sin copiar ni exponer secretos fuera del mecanismo oficial de cada herramienta.
