import { inMemoryStorage } from '@socracia/core';

import { importBundledText } from '../services/appServices';
import { DEMO_DOCUMENT_NAME, DEMO_DOCUMENT_TEXT } from '../demo/demoDocument';
import { makeServices, NOW } from './helpers/appTestHarness';

/** El temario de ejemplo tiene que recorrer el mismo pipeline que un archivo. */
describe('temario de ejemplo', () => {
  it('se importa, se persiste y queda indexado con su fuente', async () => {
    const storage = inMemoryStorage();
    const services = makeServices(storage);

    const result = await importBundledText(
      services,
      { fileName: DEMO_DOCUMENT_NAME, text: DEMO_DOCUMENT_TEXT },
      NOW,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.value.documentId).toBe(`doc-${NOW}`);
    expect(result.value.conceptCount).toBeGreaterThan(0);

    const documents = await storage.documents.listDocuments();
    expect(documents).toHaveLength(1);
    expect(documents[0]?.title).toBe('temario-ejemplo');
    expect(documents[0]?.sourceKind).toBe('document');

    const hits = await services.rag.retrieve('silencio administrativo', 3);
    expect(hits.ok).toBe(true);
    if (hits.ok) {
      expect(hits.value.length).toBeGreaterThan(0);
      expect(hits.value[0]?.chunk.documentId).toBe(`doc-${NOW}`);
    }
  });

  it('el texto de ejemplo no está vacío ni depende de red', () => {
    expect(DEMO_DOCUMENT_TEXT.length).toBeGreaterThan(2000);
    expect(DEMO_DOCUMENT_TEXT).toContain('silencio administrativo');
  });
});
