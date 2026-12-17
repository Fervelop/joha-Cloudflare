import { manejarCliente } from "../../../lib/cliente.js";
export const onRequest = contexto => manejarCliente(contexto, "crear-clave");
