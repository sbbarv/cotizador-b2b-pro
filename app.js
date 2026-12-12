// ============================================================================
// CONFIGURACIÓN MULTI-CLIENTE (PERSONALIZA AQUÍ PARA CADA EMPRESA EN 10 SEG)
// ============================================================================
const CONFIG_EMPRESA = {
    nombreComercial: "Distribuidora Industrial de Chile SpA",
    rut: "76.543.210-K",
    tituloPortal: "Cotizador",
    rubroPorDefecto: "corporativo",
    validezDias: 5,
    montoMinimoDescuento: 200000,
    porcentajeDescuento: 0.10,
    unidadesDespachoGratis: 5,
    montoDespachoGratis: 50000,
    costoDespachoBase: 5990
};

// ============================================================================
// CONFIGURACIÓN SUPABASE CLOUD (PROYECTO: cotizador-b2b-pro — SÃO PAULO)
// ============================================================================
const SUPABASE_URL = "https://whcvvzjapuvjlgmfsafo.supabase.co";
const SUPABASE_KEY = "sb_publishable_3bBt9i5CoVPH-WHaSSKwzw_pg4_HrmB";

// ============================================================================
// ESTADO GLOBAL DEL SISTEMA
// ============================================================================
let catalogoBodega = [];
let productoSeleccionadoId = null;
let carrito = [];
let tokenAdmin = null;
let emailAdmin = null;
let cotizacionGuardada = false;
let folioActual = generarNuevoFolio();

function generarNuevoFolio() {
    return `COT-${Math.floor(1000 + Math.random() * 9000)}`;
}

// ============================================================================
// UTILIDAD FINANCIERA CHILENA (FORMATO CLP: $145.000)
// ============================================================================
function formatearCLP(monto) {
    return "$" + Math.round(Number(monto) || 0).toLocaleString("es-CL");
}

function obtenerTasaIVA() {
    const selector = document.getElementById("selectorIVA");
    return selector ? Number(selector.value) : 0.19;
}

// ============================================================================
// ARRANQUE AUTOMÁTICO Y AMBIENTACIÓN POR RUBRO
// ============================================================================
window.addEventListener("DOMContentLoaded", () => {
    const rubroGuardado = localStorage.getItem("rubro_b2b_activo") || CONFIG_EMPRESA.rubroPorDefecto;
    cambiarTemaRubro(rubroGuardado);
    aplicarIdentidadEmpresa();
    actualizarTituloDocumentoPDF();
    cargarCatalogoDesdeNube();
});

function cambiarTemaRubro(rubro) {
    document.body.setAttribute("data-rubro", rubro);
    localStorage.setItem("rubro_b2b_activo", rubro);
    const selector = document.getElementById("selectorRubro");
    if (selector) selector.value = rubro;
}

function aplicarIdentidadEmpresa() {
    const titulo = document.getElementById("tituloPortal");
    if (titulo) titulo.textContent = CONFIG_EMPRESA.tituloPortal;

    const encabezadoPDF = document.getElementById("encabezadoImpresionEmpresa");
    if (encabezadoPDF) {
        encabezadoPDF.innerHTML = `
            Proveedor: ${CONFIG_EMPRESA.nombreComercial} | RUT: ${CONFIG_EMPRESA.rut}<br>
            Documento emitido electrónicamente con validez comercial por ${CONFIG_EMPRESA.validezDias} días hábiles.
        `;
    }

    const barraPromo = document.getElementById("barraPromoTexto");
    if (barraPromo) {
        const dctoPorcentaje = Math.round(CONFIG_EMPRESA.porcentajeDescuento * 100);
        barraPromo.textContent = `Despacho sin costo (${CONFIG_EMPRESA.unidadesDespachoGratis}+ unidades o pedidos sobre ${formatearCLP(CONFIG_EMPRESA.montoDespachoGratis)}) | ${dctoPorcentaje}% Descuento Volumen (sobre ${formatearCLP(CONFIG_EMPRESA.montoMinimoDescuento)} Netos)`;
    }
}

function actualizarTituloDocumentoPDF() {
    const tituloDoc = document.getElementById("tituloDocumentoPDF");
    if (!tituloDoc) return;
    const tasa = obtenerTasaIVA();
    tituloDoc.textContent = tasa > 0
        ? "COTIZACIÓN FORMAL (AFECTA A IVA)"
        : "COTIZACIÓN FORMAL (EXENTA DE IVA)";
}

function cambiarRegimenIVA() {
    actualizarTituloDocumentoPDF();
    filtrarCatalogo();
    if (cotizacionGuardada) {
        cotizacionGuardada = false;
        folioActual = generarNuevoFolio();
    }
    renderizarCarrito();
}

// ============================================================================
// CIRCUITO DE DATOS CLOUD: LEER CATÁLOGO DESDE SÃO PAULO
// ============================================================================
async function cargarCatalogoDesdeNube() {
    const contador = document.getElementById("contadorSkus");
    if (contador) {
        contador.textContent = "● Sincronizando...";
    }

    try {
        const respuesta = await fetch(`${SUPABASE_URL}/rest/v1/productos?select=*&order=nombre.asc`, {
            method: "GET",
            headers: {
                "apikey": SUPABASE_KEY,
                "Content-Type": "application/json"
            }
        });

        if (!respuesta.ok) {
            throw new Error(`Error HTTP ${respuesta.status}`);
        }

        const datosSQL = await respuesta.json();

        catalogoBodega = datosSQL.map(item => ({
            id: item.id,
            nombre: item.nombre,
            precioNeto: Number(item.precio_neto),
            stockDisponible: Number(item.stock_disponible)
        }));

        if (contador) {
            contador.textContent = `● ${catalogoBodega.length} Productos Activos`;
        }

        actualizarSelectorProductos(catalogoBodega);
        if (tokenAdmin) {
            renderizarTablaAdmin();
        }
    } catch (error) {
        console.error("Error de conexión con Supabase:", error);
        if (contador) {
            contador.textContent = "● Sin conexión";
        }
        mostrarAlerta("cajaAlerta", "Error de conexión con el servidor. Verifica tu internet e intenta nuevamente.", "#dc2626");
    }
}

// ============================================================================
// LISTA INTERACTIVA DE PRODUCTOS Y FILTRO INSTANTÁNEO
// ============================================================================
function actualizarSelectorProductos(lista) {
    const contenedor = document.getElementById("listaVisualProductos");
    if (!contenedor) return;

    if (lista.length === 0) {
        contenedor.innerHTML = `<div style="text-align:center; padding:16px; font-size:13px; color:#64748b;">No se encontraron productos con ese filtro.</div>`;
        return;
    }

    const sufijoTributario = obtenerTasaIVA() > 0 ? "+ IVA" : "Exento";
    contenedor.innerHTML = "";

    lista.forEach(prod => {
        const agotado = prod.stockDisponible <= 0;
        const seleccionado = prod.id === productoSeleccionadoId;

        const fila = document.createElement("div");
        fila.className = `product-item ${seleccionado ? "selected" : ""} ${agotado ? "out-of-stock" : ""}`;
        
        if (!agotado) {
            fila.onclick = () => seleccionarProductoVisual(prod.id);
        }

        fila.innerHTML = `
            <div class="product-item-name">${prod.nombre}</div>
            <div class="product-item-meta">
                <span class="product-price-tag">${formatearCLP(prod.precioNeto)} <span style="font-weight:400; font-size:11.5px; color:#64748b;">${sufijoTributario}</span></span>
                <span class="product-stock-pill">Stock: ${prod.stockDisponible}</span>
            </div>
        `;

        contenedor.appendChild(fila);
    });
}

function seleccionarProductoVisual(id) {
    productoSeleccionadoId = id;
    filtrarCatalogo();
}

function filtrarCatalogo() {
    const input = document.getElementById("inputBuscador");
    const texto = input ? input.value.toLowerCase().trim() : "";
    const filtrados = catalogoBodega.filter(prod => prod.nombre.toLowerCase().includes(texto));
    actualizarSelectorProductos(filtrados);
}

// ============================================================================
// PROCESADOR DE COTIZACIÓN RÁPIDA POR TEXTO
// ============================================================================
function normalizarTexto(texto) {
    return texto
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9\s]/g, " ");
}

function procesarPedidoWhatsApp() {
    const cajaTexto = document.getElementById("textoWhatsAppEntrada");
    const mensajeCrudo = cajaTexto ? cajaTexto.value.trim() : "";

    if (!mensajeCrudo) {
        mostrarAlerta("cajaAlerta", "Ingresa o pega primero la descripción del requerimiento.", "#d97706");
        return;
    }

    if (catalogoBodega.length === 0) {
        mostrarAlerta("cajaAlerta", "Los productos aún se están sincronizando.", "#d97706");
        return;
    }

    const fragmentos = mensajeCrudo.split(/[\n,;]+|\s+y\s+|\s+e\s+/i);
    const palabrasIgnoradas = new Set(["hola", "buenas", "necesito", "quiero", "cotizar", "cotizame", "favor", "por", "para", "de", "del", "la", "el", "los", "las", "un", "una", "unos", "unas", "con", "sin", "maestro", "estimado", "enviame", "manda"]);

    let agregados = [];
    let advertencias = [];

    fragmentos.forEach(frag => {
        const limpio = normalizarTexto(frag).trim();
        if (!limpio) return;

        const matchNumero = limpio.match(/\b(\d+)\b/);
        const cantidadSolicitada = matchNumero ? Number(matchNumero[1]) : 1;

        const tokens = limpio
            .split(/\s+/)
            .filter(p => p.length >= 3 && isNaN(p) && !palabrasIgnoradas.has(p))
            .map(p => (p.endsWith("es") && p.length > 4) ? p.slice(0, -2) : (p.endsWith("s") && p.length > 3 ? p.slice(0, -1) : p));

        if (tokens.length === 0) return;

        let mejorProducto = null;
        let mejorPuntaje = 0;

        catalogoBodega.forEach(prod => {
            const nombreProdNorm = normalizarTexto(prod.nombre);
            let puntaje = 0;
            tokens.forEach(tok => {
                if (nombreProdNorm.includes(tok)) puntaje++;
            });

            if (puntaje > mejorPuntaje) {
                mejorPuntaje = puntaje;
                mejorProducto = prod;
            }
        });

        if (mejorProducto && mejorPuntaje > 0) {
            const itemExistente = carrito.find(item => item.id === mejorProducto.id);
            const yaEnCarrito = itemExistente ? itemExistente.cantidad : 0;
            const cupoDisponible = mejorProducto.stockDisponible - yaEnCarrito;

            if (cupoDisponible <= 0) {
                advertencias.push(`${mejorProducto.nombre} (sin stock)`);
                return;
            }

            const cantidadFinal = Math.min(cantidadSolicitada, cupoDisponible);
            if (cantidadFinal < cantidadSolicitada) {
                advertencias.push(`${mejorProducto.nombre} ajustado a ${cantidadFinal} unid.`);
            }

            if (itemExistente) {
                itemExistente.cantidad += cantidadFinal;
            } else {
                carrito.push({
                    id: mejorProducto.id,
                    nombre: mejorProducto.nombre,
                    precioNeto: mejorProducto.precioNeto,
                    cantidad: cantidadFinal
                });
            }
            agregados.push(`${cantidadFinal}x ${mejorProducto.nombre}`);
        }
    });

    if (agregados.length === 0) {
        mostrarAlerta("cajaAlerta", "No se encontraron coincidencias en los productos para esa descripción.", "#d97706");
        return;
    }

    if (cotizacionGuardada) {
        cotizacionGuardada = false;
        folioActual = generarNuevoFolio();
    }

    cajaTexto.value = "";
    renderizarCarrito();

    let mensajeResultado = `Incorporado al resumen: ${agregados.join(" | ")}`;
    if (advertencias.length > 0) {
        mensajeResultado += ` (${advertencias.join(", ")})`;
    }
    mostrarAlerta("cajaAlerta", mensajeResultado, "#16a34a");
}

// ============================================================================
// MOTOR DE COTIZACIÓN
// ============================================================================
function agregarAlCarrito() {
    const cantidad = Number(document.getElementById("inputCantidad").value);

    if (!productoSeleccionadoId || cantidad <= 0) {
        mostrarAlerta("cajaAlerta", "Haz clic sobre un producto de la lista e indica una cantidad válida.", "#d97706");
        return;
    }

    const producto = catalogoBodega.find(p => p.id === productoSeleccionadoId);
    if (!producto) return;

    const itemExistente = carrito.find(item => item.id === productoSeleccionadoId);
    const cantidadYaEnCarrito = itemExistente ? itemExistente.cantidad : 0;

    if (cantidadYaEnCarrito + cantidad > producto.stockDisponible) {
        mostrarAlerta("cajaAlerta", `Disponibilidad insuficiente. Stock actual: ${producto.stockDisponible} unidades.`, "#dc2626");
        return;
    }

    if (itemExistente) {
        itemExistente.cantidad += cantidad;
    } else {
        carrito.push({
            id: producto.id,
            nombre: producto.nombre,
            precioNeto: producto.precioNeto,
            cantidad: cantidad
        });
    }

    if (cotizacionGuardada) {
        cotizacionGuardada = false;
        folioActual = generarNuevoFolio();
    }

    document.getElementById("inputCantidad").value = 1;
    mostrarAlerta("cajaAlerta", `Agregado: ${cantidad}x ${producto.nombre}`, "#16a34a");
    renderizarCarrito();
}

function eliminarDelCarrito(indice) {
    carrito.splice(indice, 1);
    if (cotizacionGuardada) {
        cotizacionGuardada = false;
        folioActual = generarNuevoFolio();
    }
    renderizarCarrito();
}

function vaciarCarrito() {
    if (carrito.length === 0) return;
    if (!confirm("¿Confirmas limpiar el borrador de cotización actual?")) return;
    carrito = [];
    cotizacionGuardada = false;
    folioActual = generarNuevoFolio();
    renderizarCarrito();
    mostrarAlerta("cajaAlerta", "Borrador reiniciado.", "#475569");
}

function renderizarCarrito() {
    const contenedor = document.getElementById("cajaCarrito");
    if (!contenedor) return;

    if (carrito.length === 0) {
        contenedor.innerHTML = `
            <div class="empty-state">
                <div style="font-size: 28px; margin-bottom: 8px; color: #94a3b8;">▤</div>
                <strong>Borrador de cotización listo</strong>
                <p style="margin: 4px 0 0 0; font-size: 13px; color: #64748b;">
                    Selecciona productos a la izquierda o ingresa una solicitud rápida por texto para estructurar el presupuesto.
                </p>
            </div>
        `;
        return;
    }

    const empresa = document.getElementById("inputEmpresa").value.trim() || "Cliente por Definir";
    const tasaIVA = obtenerTasaIVA();
    let subtotalNeto = 0;
    let totalUnidades = 0;
    let filasHTML = "";

    carrito.forEach((item, index) => {
        const subtotalItem = item.precioNeto * item.cantidad;
        subtotalNeto += subtotalItem;
        totalUnidades += item.cantidad;

        filasHTML += `
            <tr>
                <td>${item.nombre}</td>
                <td style="text-align:center;">${item.cantidad}</td>
                <td>${formatearCLP(item.precioNeto)}</td>
                <td><strong>${formatearCLP(subtotalItem)}</strong></td>
                <td class="no-imprimir" style="text-align:center;">
                    <button onclick="eliminarDelCarrito(${index})" style="background:#dc2626; color:white; border:none; padding:4px 8px; border-radius:4px; cursor:pointer; font-size:11px;">Quitar</button>
                </td>
            </tr>
        `;
    });

    const descuento = subtotalNeto > CONFIG_EMPRESA.montoMinimoDescuento
        ? Math.round(subtotalNeto * CONFIG_EMPRESA.porcentajeDescuento)
        : 0;
    const netoConDescuento = subtotalNeto - descuento;
    const despacho = (totalUnidades >= CONFIG_EMPRESA.unidadesDespachoGratis || netoConDescuento > CONFIG_EMPRESA.montoDespachoGratis)
        ? 0
        : CONFIG_EMPRESA.costoDespachoBase;
    const baseImponible = netoConDescuento + despacho;
    const iva = Math.round(baseImponible * tasaIVA);
    const totalFinal = baseImponible + iva;

    const dctoLabel = Math.round(CONFIG_EMPRESA.porcentajeDescuento * 100);
    const etiquetaIVA = tasaIVA > 0 ? "IVA (19%)" : "IVA Exento (0%)";
    const etiquetaTotal = tasaIVA > 0 ? "TOTAL FINAL (IVA INCLUIDO)" : "TOTAL FINAL EXENTO";
    const textoBotonGuardar = cotizacionGuardada ? "Registrada en Historial" : "Guardar en Historial";
    const colorBotonGuardar = cotizacionGuardada ? "#64748b" : "#2563eb";

    contenedor.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; border-bottom:2px solid #e2e8f0; padding-bottom:10px;">
            <div>
                <strong>Cliente:</strong> ${empresa}<br>
                <span style="font-size:12px; color:#64748b;">Unidades: ${totalUnidades} | Condición: ${tasaIVA > 0 ? "Afecta 19%" : "Exenta 0%"}</span>
            </div>
            <div style="text-align:right;">
                <span style="background:#0f172a; color:white; padding:4px 10px; border-radius:6px; font-weight:bold; font-size:13px;">${folioActual}</span>
            </div>
        </div>

        <table style="width:100%; border-collapse:collapse; margin-bottom:15px;">
            <thead>
                <tr style="background:#f8fafc; text-align:left;">
                    <th style="padding:8px;">Producto</th>
                    <th style="padding:8px; text-align:center;">Cant.</th>
                    <th style="padding:8px;">Neto Unit.</th>
                    <th style="padding:8px;">Subtotal</th>
                    <th class="no-imprimir" style="padding:8px; text-align:center;">Acción</th>
                </tr>
            </thead>
            <tbody>
                ${filasHTML}
            </tbody>
        </table>

        <div style="text-align:right; line-height:1.8; font-size:14.5px; border-top:2px solid #e2e8f0; padding-top:10px;">
            <div>Subtotal Neto: <strong>${formatearCLP(subtotalNeto)}</strong></div>
            <div style="color:#16a34a;">Descuento Volumen (${dctoLabel}% > ${formatearCLP(CONFIG_EMPRESA.montoMinimoDescuento)}): <strong>-${formatearCLP(descuento)}</strong></div>
            <div>Costo de Despacho: <strong>${despacho === 0 ? "Sin costo ($0)" : formatearCLP(despacho)}</strong></div>
            <div>${etiquetaIVA}: <strong>${formatearCLP(iva)}</strong></div>
            <div style="font-size:19px; color:#0f172a; margin-top:6px; padding-top:6px; border-top:1px dashed #cbd5e1;">
                ${etiquetaTotal}: <strong>${formatearCLP(totalFinal)}</strong>
            </div>
        </div>

        <div class="no-imprimir" style="display:flex; flex-wrap:wrap; gap:10px; margin-top:16px;">
            <button id="btnGuardarHistorial" onclick="registrarCotizacionEnNube(${subtotalNeto}, ${totalFinal})" ${cotizacionGuardada ? "disabled" : ""} style="flex:1; min-width:150px; background:${colorBotonGuardar}; color:white; border:none; padding:11px; border-radius:8px; font-weight:bold; cursor:pointer; font-size:13px;">
                ${textoBotonGuardar}
            </button>
            <button onclick="window.print()" style="flex:1; min-width:150px; background:#0f172a; color:white; border:none; padding:11px; border-radius:8px; font-weight:bold; cursor:pointer; font-size:13px;">
                Exportar PDF Formal
            </button>
            <button onclick="enviarPorWhatsApp(${totalFinal})" style="flex:1; min-width:150px; background:#15803d; color:white; border:none; padding:11px; border-radius:8px; font-weight:bold; cursor:pointer; font-size:13px;">
                Enviar por WhatsApp
            </button>
        </div>
    `;
}

// ============================================================================
// REGISTRO DE COTIZACIONES EN POSTGRESQL
// ============================================================================
async function registrarCotizacionEnNube(subtotalNeto, totalFinal) {
    if (carrito.length === 0 || cotizacionGuardada) return;

    const empresa = document.getElementById("inputEmpresa").value.trim() || "Cliente por Definir";
    const regimenEtiqueta = obtenerTasaIVA() > 0 ? "[Afecto 19%]" : "[Exento 0%]";
    const detalleTexto = `${regimenEtiqueta} ` + carrito.map(item => `${item.cantidad}x ${item.nombre}`).join(", ");

    const btn = document.getElementById("btnGuardarHistorial");
    if (btn) {
        btn.disabled = true;
        btn.textContent = "Registrando...";
    }

    try {
        const respuesta = await fetch(`${SUPABASE_URL}/rest/v1/ordenes_compra`, {
            method: "POST",
            headers: {
                "apikey": SUPABASE_KEY,
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                folio: folioActual,
                cliente: empresa,
                detalle_productos: detalleTexto,
                subtotal_neto: Math.round(subtotalNeto),
                total_final: Math.round(totalFinal)
            })
        });

        if (!respuesta.ok) throw new Error(`Error HTTP ${respuesta.status}`);

        cotizacionGuardada = true;
        renderizarCarrito();
        mostrarAlerta("cajaAlerta", `Cotización ${folioActual} respaldada en el historial.`, "#16a34a");

        if (tokenAdmin) {
            cargarDashboardGerencial();
        }
    } catch (error) {
        console.error("Error al guardar cotización:", error);
        if (btn) {
            btn.disabled = false;
            btn.textContent = "Guardar en Historial";
        }
        mostrarAlerta("cajaAlerta", "No se pudo registrar la cotización. Intenta nuevamente en unos segundos.", "#dc2626");
    }
}

function enviarPorWhatsApp(totalFinal) {
    const empresa = document.getElementById("inputEmpresa").value.trim() || "Cliente";
    const tasaIVA = obtenerTasaIVA();
    const sufijoItem = tasaIVA > 0 ? "+ IVA" : "(Exento)";
    const textoTotal = tasaIVA > 0 ? "Total Final (IVA incluido)" : "Total Final Exento";

    let mensaje = `Estimados *${empresa}*, adjunto detalle de cotización formal *${folioActual}* de *${CONFIG_EMPRESA.nombreComercial}*:\n\n`;

    carrito.forEach(item => {
        mensaje += `• ${item.cantidad}x ${item.nombre} (${formatearCLP(item.precioNeto * item.cantidad)} ${sufijoItem})\n`;
    });

    mensaje += `\n*${textoTotal}: ${formatearCLP(totalFinal)}*\nQuedamos atentos a su confirmación.`;
    window.open(`https://wa.me/?text=${encodeURIComponent(mensaje)}`, "_blank");
}

// ============================================================================
// AUTENTICACIÓN EMPRESARIAL CON SUPABASE AUTH (JWT)
// ============================================================================
function alternarPanelAdmin() {
    const cajaLogin = document.getElementById("cajaLoginAdmin");
    const panelAdmin = document.getElementById("panelAdmin");

    if (tokenAdmin) {
        panelAdmin.style.display = panelAdmin.style.display === "block" ? "none" : "block";
        if (panelAdmin.style.display === "block") {
            renderizarTablaAdmin();
            cargarDashboardGerencial();
        }
        return;
    }

    cajaLogin.style.display = cajaLogin.style.display === "block" ? "none" : "block";
}

async function iniciarSesionAdmin() {
    const email = document.getElementById("loginEmail").value.trim();
    const password = document.getElementById("loginPassword").value;

    if (!email || !password) {
        mostrarAlerta("alertaLogin", "Ingresa tu correo corporativo y contraseña.", "#d97706");
        return;
    }

    mostrarAlerta("alertaLogin", "Verificando credenciales...", "#2563eb");

    try {
        const respuesta = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
            method: "POST",
            headers: {
                "apikey": SUPABASE_KEY,
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                email: email,
                password: password
            })
        });

        const datos = await respuesta.json();

        if (!respuesta.ok) {
            throw new Error(datos.error_description || datos.msg || "Credenciales inválidas");
        }

        tokenAdmin = datos.access_token;
        emailAdmin = datos.user.email;

        document.getElementById("loginPassword").value = "";
        document.getElementById("cajaLoginAdmin").style.display = "none";
        document.getElementById("panelAdmin").style.display = "block";
        document.getElementById("infoUsuarioLogueado").textContent = `Sesión activa: ${emailAdmin}`;

        renderizarTablaAdmin();
        cargarDashboardGerencial();
    } catch (error) {
        console.error("Error de autenticación:", error);
        mostrarAlerta("alertaLogin", `Acceso denegado: ${error.message}`, "#dc2626");
    }
}

function cerrarSesionAdmin() {
    tokenAdmin = null;
    emailAdmin = null;
    document.getElementById("panelAdmin").style.display = "none";
    mostrarAlerta("cajaAlerta", "Sesión administrativa cerrada.", "#475569");
}

// ============================================================================
// CAMBIO PRIVADO DE CONTRASEÑA (PUT /auth/v1/user — ENCRIPTADO POR SUPABASE)
// ============================================================================
async function cambiarContrasenaAdmin() {
    if (!tokenAdmin) {
        mostrarAlerta("alertaPassword", "Debes tener una sesión activa para cambiar tu clave.", "#dc2626");
        return;
    }

    const inputPass = document.getElementById("nuevaPasswordAdmin");
    const nuevaClave = inputPass ? inputPass.value.trim() : "";

    if (nuevaClave.length < 6) {
        mostrarAlerta("alertaPassword", "La nueva contraseña debe tener al menos 6 caracteres.", "#d97706");
        return;
    }

    mostrarAlerta("alertaPassword", "Actualizando credencial de forma encriptada...", "#2563eb");

    try {
        const respuesta = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
            method: "PUT",
            headers: {
                "apikey": SUPABASE_KEY,
                "Authorization": `Bearer ${tokenAdmin}`,
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                password: nuevaClave
            })
        });

        const datos = await respuesta.json();

        if (!respuesta.ok) {
            throw new Error(datos.msg || datos.error_description || "No se pudo actualizar la clave");
        }

        inputPass.value = "";
        mostrarAlerta("alertaPassword", "Contraseña actualizada. Solo tú conoces tu nueva clave.", "#16a34a");
    } catch (error) {
        console.error("Error al cambiar contraseña:", error);
        mostrarAlerta("alertaPassword", `Error: ${error.message}`, "#dc2626");
    }
}

// ============================================================================
// DASHBOARD GERENCIAL EN VIVO
// ============================================================================
async function cargarDashboardGerencial() {
    const contenedor = document.getElementById("dashboardGerencial");
    if (!contenedor || !tokenAdmin) return;

    contenedor.innerHTML = `<p style="font-size:13px; color:#64748b;">Cargando indicadores comerciales...</p>`;

    try {
        const respuesta = await fetch(`${SUPABASE_URL}/rest/v1/ordenes_compra?select=*&order=creado_en.desc`, {
            method: "GET",
            headers: {
                "apikey": SUPABASE_KEY,
                "Authorization": `Bearer ${tokenAdmin}`,
                "Content-Type": "application/json"
            }
        });

        if (!respuesta.ok) throw new Error(`Error HTTP ${respuesta.status}`);

        const ordenes = await respuesta.json();

        const cantidadOrdenes = ordenes.length;
        const totalCotizado = ordenes.reduce((acum, ord) => acum + Number(ord.total_final || 0), 0);
        const ticketPromedio = cantidadOrdenes > 0 ? Math.round(totalCotizado / cantidadOrdenes) : 0;

        let filasHistorial = "";
        if (cantidadOrdenes === 0) {
            filasHistorial = `<tr><td colspan="4" style="text-align:center; padding:10px; color:#64748b;">Sin cotizaciones registradas aún.</td></tr>`;
        } else {
            ordenes.slice(0, 8).forEach(ord => {
                const fecha = new Date(ord.creado_en).toLocaleDateString("es-CL");
                filasHistorial += `
                    <tr style="border-bottom:1px solid #e2e8f0;">
                        <td style="padding:6px;"><strong>${ord.folio}</strong><br><span style="font-size:11px; color:#64748b;">${fecha}</span></td>
                        <td style="padding:6px;">${ord.cliente}</td>
                        <td style="padding:6px; font-size:12px;">${ord.detalle_productos}</td>
                        <td style="padding:6px; text-align:right; font-weight:bold; color:#0f172a;">${formatearCLP(ord.total_final)}</td>
                    </tr>
                `;
            });
        }

        contenedor.innerHTML = `
            <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap:10px; margin-bottom:14px;">
                <div style="background:#f0fdf4; border:1px solid #bbf7d0; padding:12px; border-radius:8px;">
                    <div style="font-size:11px; color:#166534; font-weight:bold;">TOTAL COTIZADO</div>
                    <div style="font-size:18px; font-weight:bold; color:#14532d; margin-top:4px;">${formatearCLP(totalCotizado)}</div>
                </div>
                <div style="background:#eff6ff; border:1px solid #bfdbfe; padding:12px; border-radius:8px;">
                    <div style="font-size:11px; color:#1e40af; font-weight:bold;">COTIZACIONES EMITIDAS</div>
                    <div style="font-size:18px; font-weight:bold; color:#1e3a8a; margin-top:4px;">${cantidadOrdenes}</div>
                </div>
                <div style="background:#faf5ff; border:1px solid #e9d5ff; padding:12px; border-radius:8px;">
                    <div style="font-size:11px; color:#6b21a8; font-weight:bold;">TICKET PROMEDIO</div>
                    <div style="font-size:18px; font-weight:bold; color:#581c87; margin-top:4px;">${formatearCLP(ticketPromedio)}</div>
                </div>
            </div>

            <div style="font-size:12px; font-weight:bold; color:#334155; margin-bottom:6px;">Historial Reciente de Cotizaciones</div>
            <div style="max-height:200px; overflow-y:auto; border:1px solid #e2e8f0; border-radius:6px; background:white;">
                <table style="width:100%; border-collapse:collapse; font-size:13px;">
                    <thead>
                        <tr style="background:#f8fafc; text-align:left; border-bottom:1px solid #cbd5e1;">
                            <th style="padding:6px;">Folio</th>
                            <th style="padding:6px;">Cliente</th>
                            <th style="padding:6px;">Detalle</th>
                            <th style="padding:6px; text-align:right;">Total</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${filasHistorial}
                    </tbody>
                </table>
            </div>
        `;
    } catch (error) {
        console.error("Error cargando Dashboard:", error);
        contenedor.innerHTML = `<p style="color:#dc2626; font-size:13px;">No se pudo cargar el historial.</p>`;
    }
}

// ============================================================================
// TABLA DE ADMINISTRACIÓN DE INVENTARIO
// ============================================================================
function renderizarTablaAdmin() {
    const contenedor = document.getElementById("tablaAdminBodega");
    if (!contenedor) return;

    const capitalInmovilizado = catalogoBodega.reduce((acum, prod) => {
        return acum + (prod.precioNeto * prod.stockDisponible);
    }, 0);

    let filasAdmin = "";
    catalogoBodega.forEach(prod => {
        filasAdmin += `
            <tr>
                <td>#${prod.id}</td>
                <td><strong>${prod.nombre}</strong></td>
                <td>
                    <input type="number" id="edit-precio-${prod.id}" value="${prod.precioNeto}" min="1" style="width:95px; padding:4px;">
                </td>
                <td>
                    <input type="number" id="edit-stock-${prod.id}" value="${prod.stockDisponible}" min="0" style="width:65px; padding:4px;">
                </td>
                <td style="display:flex; gap:5px;">
                    <button onclick="actualizarProductoAdmin(${prod.id})" style="background:#2563eb; color:white; border:none; padding:5px 8px; border-radius:4px; cursor:pointer; font-size:12px;">Guardar</button>
                    <button onclick="eliminarProductoAdmin(${prod.id}, '${prod.nombre.replace(/'/g, "\\'")}')" style="background:#dc2626; color:white; border:none; padding:5px 8px; border-radius:4px; cursor:pointer; font-size:12px;">Eliminar</button>
                </td>
            </tr>
        `;
    });

    contenedor.innerHTML = `
        <div style="background:#f8fafc; border:1px solid #cbd5e1; padding:10px; border-radius:8px; margin:15px 0; font-weight:bold; color:#0f172a; font-size:13px;">
            Valorización de Inventario en Bodega (Neto): ${formatearCLP(capitalInmovilizado)}
        </div>

        <table style="width:100%; border-collapse:collapse; font-size:13px;">
            <thead>
                <tr style="background:#e2e8f0; text-align:left;">
                    <th style="padding:6px;">ID</th>
                    <th style="padding:6px;">Producto</th>
                    <th style="padding:6px;">Valor Neto</th>
                    <th style="padding:6px;">Stock</th>
                    <th style="padding:6px;">Acciones</th>
                </tr>
            </thead>
            <tbody>
                ${filasAdmin}
            </tbody>
        </table>
    `;
}

// ============================================================================
// CRUD CLOUD PROTEGIDO POR TOKEN JWT
// ============================================================================
async function crearNuevoProducto() {
    if (!tokenAdmin) {
        mostrarAlerta("alertaAdmin", "Sesión expirada. Inicia sesión nuevamente.", "#dc2626");
        return;
    }

    const nombre = document.getElementById("adminNombre").value.trim();
    const precio = Number(document.getElementById("adminPrecio").value);
    const stock = Number(document.getElementById("adminStock").value);

    if (!nombre || precio <= 0 || stock < 0) {
        mostrarAlerta("alertaAdmin", "Ingresa nombre, valor mayor a $0 y stock válido.", "#dc2626");
        return;
    }

    try {
        const respuesta = await fetch(`${SUPABASE_URL}/rest/v1/productos`, {
            method: "POST",
            headers: {
                "apikey": SUPABASE_KEY,
                "Authorization": `Bearer ${tokenAdmin}`,
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                nombre: nombre,
                precio_neto: precio,
                stock_disponible: stock
            })
        });

        if (!respuesta.ok) throw new Error(`Error HTTP ${respuesta.status}`);

        document.getElementById("adminNombre").value = "";
        document.getElementById("adminPrecio").value = "";
        document.getElementById("adminStock").value = "";

        await cargarCatalogoDesdeNube();
        mostrarAlerta("alertaAdmin", `Producto "${nombre}" incorporado.`, "#16a34a");
    } catch (error) {
        console.error("Error POST:", error);
        mostrarAlerta("alertaAdmin", "No se pudo registrar el producto. Intenta nuevamente en unos segundos.", "#dc2626");
    }
}

async function actualizarProductoAdmin(id) {
    if (!tokenAdmin) return;

    const nuevoPrecio = Number(document.getElementById(`edit-precio-${id}`).value);
    const nuevoStock = Number(document.getElementById(`edit-stock-${id}`).value);

    if (nuevoPrecio <= 0 || nuevoStock < 0) {
        mostrarAlerta("alertaAdmin", "El valor debe ser > $0 y el stock >= 0.", "#dc2626");
        return;
    }

    try {
        const respuesta = await fetch(`${SUPABASE_URL}/rest/v1/productos?id=eq.${id}`, {
            method: "PATCH",
            headers: {
                "apikey": SUPABASE_KEY,
                "Authorization": `Bearer ${tokenAdmin}`,
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                precio_neto: nuevoPrecio,
                stock_disponible: nuevoStock
            })
        });

        if (!respuesta.ok) throw new Error(`Error HTTP ${respuesta.status}`);

        await cargarCatalogoDesdeNube();
        mostrarAlerta("alertaAdmin", `Producto #${id} actualizado.`, "#16a34a");
    } catch (error) {
        console.error("Error PATCH:", error);
        mostrarAlerta("alertaAdmin", "No se pudo actualizar el producto. Intenta nuevamente.", "#dc2626");
    }
}

async function eliminarProductoAdmin(id, nombre) {
    if (!tokenAdmin) return;

    const enCarrito = carrito.some(item => item.id === id);
    if (enCarrito) {
        mostrarAlerta("alertaAdmin", "No puedes eliminar un producto incluido en el borrador actual.", "#d97706");
        return;
    }

    if (!confirm(`¿Eliminar definitivamente "${nombre}" del catálogo?`)) return;

    try {
        const respuesta = await fetch(`${SUPABASE_URL}/rest/v1/productos?id=eq.${id}`, {
            method: "DELETE",
            headers: {
                "apikey": SUPABASE_KEY,
                "Authorization": `Bearer ${tokenAdmin}`
            }
        });

        if (!respuesta.ok) throw new Error(`Error HTTP ${respuesta.status}`);

        await cargarCatalogoDesdeNube();
        mostrarAlerta("alertaAdmin", `"${nombre}" eliminado del catálogo.`, "#475569");
    } catch (error) {
        console.error("Error DELETE:", error);
        mostrarAlerta("alertaAdmin", "No se pudo eliminar el producto. Intenta nuevamente.", "#dc2626");
    }
}

// ============================================================================
// UTILIDAD VISUAL DE ALERTAS
// ============================================================================
function mostrarAlerta(idElemento, texto, color) {
    const caja = document.getElementById(idElemento);
    if (!caja) return;
    caja.textContent = texto;
    caja.style.color = color;
    caja.style.fontWeight = "600";
}