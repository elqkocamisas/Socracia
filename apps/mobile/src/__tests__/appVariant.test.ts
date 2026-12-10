import { parseBuildInfo } from '../services/appVariant';

describe('canal de compilación', () => {
  it('trata como producción un extra vacío', () => {
    expect(parseBuildInfo({}, '1.0.0')).toEqual({ variant: 'prod', build: 'dev', version: '1.0.0' });
  });

  it('trata como producción un extra ausente', () => {
    expect(parseBuildInfo(undefined, '1.0.0').variant).toBe('prod');
  });

  it('trata como producción un valor desconocido', () => {
    expect(parseBuildInfo({ variant: 'staging' }, '1.0.0').variant).toBe('prod');
  });

  it('reconoce el banco de pruebas y su número de compilación', () => {
    expect(parseBuildInfo({ variant: 'test', testBuild: '42' }, '1.0.0')).toEqual({
      variant: 'test',
      build: '42',
      version: '1.0.0',
    });
  });

  it('cae a "dev" si el número de compilación viene vacío', () => {
    expect(parseBuildInfo({ variant: 'test', testBuild: '' }, '1.0.0').build).toBe('dev');
  });
});
