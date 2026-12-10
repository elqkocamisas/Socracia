/* eslint-disable @typescript-eslint/no-require-imports --
   La prueba comprueba que en Android no se pide el paquete, así que el módulo
   se carga a propósito dentro de cada caso. */

import type { createOnnxSession, onnxRuntimeDisponible } from '../services/onnxSession';

jest.mock('react-native', () => ({ Platform: { OS: 'android' } }));

// Si alguien vuelve a pedir el paquete en Android, este centinela lo delata:
// en el dispositivo esa carga no es recuperable.
jest.mock('onnxruntime-react-native', () => {
  throw new TypeError("Cannot read property 'install' of null");
});

describe('modelo semántico en Android', () => {
  it('no está disponible sin intentar cargar el binding', () => {
    const servicio = require('../services/onnxSession') as {
      onnxRuntimeDisponible: typeof onnxRuntimeDisponible;
    };
    expect(servicio.onnxRuntimeDisponible()).toBe(false);
  });

  it('explica que el motor no está enlazado al crear la sesión', async () => {
    const servicio = require('../services/onnxSession') as {
      createOnnxSession: typeof createOnnxSession;
    };
    await expect(servicio.createOnnxSession('/modelo.onnx')).rejects.toThrow(/no está enlazado/);
  });
});
