import assert from 'node:assert/strict';
import test from 'node:test';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';

test('Zod 4 validation reports field errors without crashing appointment forms', async () => {
  const schema = z.object({
    name: z.string().min(2, 'Name is required'),
    mobile: z.string().min(8, 'Mobile number is required'),
  });
  const result = await zodResolver(schema)(
    { name: '', mobile: '' },
    {},
    { fields: {}, shouldUseNativeValidation: false },
  );

  assert.equal(result.errors.name?.message, 'Name is required');
  assert.equal(result.errors.mobile?.message, 'Mobile number is required');
});
