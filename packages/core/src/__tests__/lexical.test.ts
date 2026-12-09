import { Bm25Index, foldAccents, tokenizeEs } from '../rag/lexical';

describe('tokenizeEs', () => {
  it('quita tildes y mayúsculas', () => {
    expect(tokenizeEs('Órgano JERÁRQUICO')).toEqual(['organo', 'jerarquico']);
  });

  it('reduce plurales a la forma singular', () => {
    expect(tokenizeEs('recursos administrativos')).toEqual(['recurso', 'administrativo']);
    expect(tokenizeEs('actos y leyes')).toEqual(['acto', 'ley']);
  });

  it('descarta palabras vacías y términos de una o dos letras', () => {
    expect(tokenizeEs('el acto de la administración es unilateral')).toEqual([
      'acto',
      'administracion',
      'unilateral',
    ]);
  });

  it('no toca palabras cortas que ya están en singular', () => {
    expect(tokenizeEs('ley')).toEqual(['ley']);
    expect(foldAccents('acción')).toBe('accion');
  });
});

describe('Bm25Index', () => {
  const documents = [
    'El procedimiento administrativo se tramita por vía electrónica.',
    'El procedimiento administrativo común y la caducidad del procedimiento.',
    'Los actos administrativos se notifican al interesado.',
  ];

  it('puntúa más alto el fragmento que contiene el término raro', () => {
    const scores = new Bm25Index(documents).scores('caducidad');
    const [primero, segundo, tercero] = scores as [number, number, number];
    expect(segundo).toBeGreaterThan(0);
    expect(primero).toBe(0);
    expect(tercero).toBe(0);
  });

  it('un término presente en todos los documentos aporta poco', () => {
    const scores = new Bm25Index(documents).scores('procedimiento');
    const [primero, segundo, tercero] = scores as [number, number, number];
    expect(primero).toBeGreaterThan(0);
    expect(segundo).toBeGreaterThan(0);
    expect(tercero).toBe(0);
    // IDF bajo: el término común no separa los dos primeros como haría uno raro.
    expect(Math.abs(primero - segundo)).toBeLessThan(1);
  });

  it('devuelve ceros cuando la consulta no comparte ningún término', () => {
    expect(new Bm25Index(documents).scores('integral definida')).toEqual([0, 0, 0]);
  });

  it('normaliza a [0, 1) y conserva el orden', () => {
    expect(Bm25Index.normalize(0)).toBe(0);
    expect(Bm25Index.normalize(-3)).toBe(0);
    const bajo = Bm25Index.normalize(0.5);
    const alto = Bm25Index.normalize(4);
    expect(bajo).toBeGreaterThan(0);
    expect(alto).toBeLessThan(1);
    expect(alto).toBeGreaterThan(bajo);
  });
});
