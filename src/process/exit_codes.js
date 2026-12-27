// SPDX-License-Identifier: CC0-1.0
/**
 * The code an agent's process ends with when the game server never let it in, for a reason time can mend: nothing
 * answers there, or it is starting, stopping or full. Any other failure ends it with 1. (75 is the usual code for
 * "try again later", EX_TEMPFAIL.)
 */
export const SERVER_AWAY = 75;
