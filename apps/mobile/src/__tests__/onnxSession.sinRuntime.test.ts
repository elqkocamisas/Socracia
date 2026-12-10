/* eslint-disable @typescript-eslint/no-require-imports --
   El objeto de la prueba es la carga diferida: el módulo se pide con `require`
   dentro de cada caso para reproducir el fallo al importarlo. */

import type { createOnnxSession, onnxRuntimeDisponible } from '../services/onnxSession';

jest.mock('onnxruntime-react-native', () => {
  throw new TypeError("Cannot read property 'install' of null");
});

describe('runtime ONNX ausente', () => {
  it('deja cargar el servicio sin lanzar', () => {
    expect(() => require('../services/onnxSession')).not.toThrow();
  });

  it('declara el modelo semántico como no disponible', () => {
    const servicio = require('../services/onnxSession') as {
      onnxRuntimeDisponible: typeof onnxRuntimeDisponible;
    };
    expect(servicio.onnxRuntimeDisponible()).toBe(false);
  });

  it('hace rechazar la creación de la sesión en vez de abortar el proceso', async () => {
    const servicio = require('../services/onnxSession') as {
      createOnnxSession: typeof createOnnxSession;
    };
    await expect(servicio.createOnnxSession('/modelo.onnx')).rejects.toThrow(/install/);
  });
});
