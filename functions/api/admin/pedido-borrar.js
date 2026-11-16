/* Gestión privada (requiere la sesión del panel). La lógica está en lib/admin.js */
import { manejar } from "../../../lib/admin.js";
export const onRequest = contexto => manejar(contexto, "pedido-borrar");
