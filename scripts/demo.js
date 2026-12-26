/**
 * Dispara requisições contra o proxy e mostra qual chave atendeu cada uma.
 * Uso: npm start (em outro terminal) e depois: npm run demo
 */
const BASE = process.env.BASE || 'http://localhost:3000';
const TOTAL = Number(process.env.TOTAL || 12);

const main = async () => {
  console.log(`\n  Testando rodízio em ${BASE}/v1/messages (${TOTAL} pedidos)\n`);
  for (let i = 1; i <= TOTAL; i += 1) {
    const started = Date.now();
    try {
      const res = await fetch(`${BASE}/v1/messages`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: 'claude-sonnet-4-5',
          max_tokens: 64,
          messages: [{ role: 'user', content: `pedido ${i}` }],
        }),
      });
      const key = res.headers.get('x-rodizio-key') || '-';
      const ms = Date.now() - started;
      const mark = res.ok ? '✓' : '×';
      console.log(`  ${mark} #${String(i).padStart(2, '0')}  ${String(res.status).padEnd(3)}  ${key.padEnd(12)}  ${String(ms).padStart(4)}ms`);
    } catch (err) {
      console.log(`  ! #${i} falhou: ${err.message}`);
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  console.log('');
};

main();
