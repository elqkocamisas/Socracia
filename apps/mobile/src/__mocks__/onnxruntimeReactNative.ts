/**
 * Sustituto de `onnxruntime-react-native` para las pruebas.
 *
 * El módulo real enlaza código nativo y no se puede cargar en Node. La app solo
 * usa `InferenceSession.create`; aquí se devuelve una sesión que responde con
 * tensores vacíos, suficiente para comprobar el cableado sin inferencia.
 */
export class Tensor {
  public constructor(
    public readonly type: string,
    public readonly data: ArrayLike<number>,
    public readonly dims: readonly number[],
  ) {}
}

export const InferenceSession = {
  create: async (): Promise<{
    inputNames: string[];
    run: (feeds: Record<string, Tensor>) => Promise<Record<string, Tensor>>;
  }> => ({
    inputNames: ['input_ids', 'attention_mask', 'token_type_ids'],
    run: async () => ({
      last_hidden_state: new Tensor('float32', new Float32Array(0), [1, 1, 384]),
    }),
  }),
};
