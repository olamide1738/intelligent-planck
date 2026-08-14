document.addEventListener('DOMContentLoaded', () => {
  checkHealth();
  setDefaultDate();
  setupEventListeners();
});

function switchTab(tabId, btnElement) {
  document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
  document.querySelectorAll('.tab-content').forEach(content => content.classList.remove('active'));

  const targetBtn = btnElement || (event && event.currentTarget) || (event && event.target && event.target.closest('.tab-btn'));
  if (targetBtn) {
    targetBtn.classList.add('active');
  }
  document.getElementById(`tab-${tabId}`).classList.add('active');
}

function setDefaultDate() {
  const today = new Date().toISOString().split('T')[0];
  const dateInput = document.getElementById('reconDate');
  if (dateInput) dateInput.value = today;
}

async function checkHealth() {
  try {
    const res = await fetch('/healthz');
    const data = await res.json();
    const statusText = document.getElementById('statusText');
    const statusBadge = document.getElementById('serviceStatus');

    if (res.ok && data.status === 'healthy') {
      statusText.textContent = 'System Healthy (DB & Redis Active)';
      statusBadge.style.color = 'var(--accent-emerald)';
    } else {
      statusText.textContent = 'System Degraded';
      statusBadge.style.color = 'var(--accent-amber)';
    }
  } catch {
    const statusText = document.getElementById('statusText');
    if (statusText) statusText.textContent = 'Offline';
  }
}

function setupEventListeners() {
  const amountInput = document.getElementById('amountNaira');
  const koboPreview = document.getElementById('koboPreview');
  if (amountInput && koboPreview) {
    amountInput.addEventListener('input', (e) => {
      const val = parseFloat(e.target.value) || 0;
      koboPreview.textContent = `${(val * 100).toLocaleString()} kobo`;
    });
  }

  // Payment Intent Form Submit
  const intentForm = document.getElementById('intentForm');
  if (intentForm) {
    intentForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const gateway = document.getElementById('gatewaySelect').value;
      const amountNaira = parseFloat(document.getElementById('amountNaira').value);
      const customerId = document.getElementById('customerId').value;
      const email = document.getElementById('customerEmail').value;
      const amountKobo = Math.round(amountNaira * 100);

      const idempotencyKey = `ui_intent_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

      try {
        const res = await fetch('/v1/payment-intents', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': idempotencyKey,
          },
          body: JSON.stringify({ gateway, amountKobo, customerId, email }),
        });

        const data = await res.json();
        const intentResult = document.getElementById('intentResult');
        const intentJson = document.getElementById('intentJson');

        intentResult.style.display = 'block';
        intentJson.textContent = JSON.stringify(data, null, 2);

        if (res.ok && data.gatewayReference) {
          document.getElementById('simGatewayRef').value = data.gatewayReference;
          document.getElementById('simAmountNaira').value = amountNaira;
        }
      } catch (err) {
        alert(`Failed to initialize payment intent: ${err.message}`);
      }
    });
  }

  // Trigger Simulated Webhook
  const btnSimulateWebhook = document.getElementById('btnSimulateWebhook');
  if (btnSimulateWebhook) {
    btnSimulateWebhook.addEventListener('click', async () => {
      const gateway = document.getElementById('gatewaySelect').value;
      const gatewayRef = document.getElementById('simGatewayRef').value;
      const amountNaira = parseFloat(document.getElementById('simAmountNaira').value) || 500;
      const amountKobo = Math.round(amountNaira * 100);

      if (!gatewayRef) {
        alert('Please create a payment intent first or enter a gateway reference.');
        return;
      }

      const gatewayEventId = `sim_evt_${Date.now()}_${Math.floor(Math.random() * 1000)}`;

      const endpoint = gateway === 'paystack' ? '/v1/webhooks/paystack' : '/v1/webhooks/flutterwave';

      const payload = gateway === 'paystack'
        ? {
            event: 'charge.success',
            data: { id: gatewayEventId, reference: gatewayRef, amount: amountKobo, status: 'success' },
          }
        : {
            event: 'charge.completed',
            data: { id: gatewayEventId, tx_ref: gatewayRef, amount: amountNaira, status: 'successful' },
          };

      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-simulated-webhook': 'true',
            'x-paystack-signature': 'simulated',
            'verif-hash': 'simulated',
          },
          body: JSON.stringify(payload),
        });

        const data = await res.json();
        const webhookResult = document.getElementById('webhookResult');
        const webhookJson = document.getElementById('webhookJson');

        webhookResult.style.display = 'block';
        webhookJson.textContent = JSON.stringify(data, null, 2);
      } catch (err) {
        alert(`Webhook simulation failed: ${err.message}`);
      }
    });
  }

  // Transfers Form Submit
  const transferForm = document.getElementById('transferForm');
  if (transferForm) {
    transferForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fromAccountId = document.getElementById('fromAccountId').value;
      const toAccountId = document.getElementById('toAccountId').value;
      const amountNaira = parseFloat(document.getElementById('transferAmountNaira').value);
      const description = document.getElementById('transferDesc').value;
      const amountKobo = Math.round(amountNaira * 100);
      const idempotencyKey = `ui_tx_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

      try {
        const res = await fetch('/v1/transfers', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': idempotencyKey,
          },
          body: JSON.stringify({ fromAccountId, toAccountId, amountKobo, description }),
        });

        const data = await res.json();
        const transferResult = document.getElementById('transferResult');
        transferResult.innerHTML = `<div class="code-block">${JSON.stringify(data, null, 2)}</div>`;
      } catch (err) {
        alert(`Transfer failed: ${err.message}`);
      }
    });
  }

  // Refund Form Submit
  const refundForm = document.getElementById('refundForm');
  if (refundForm) {
    refundForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const originalTransactionId = document.getElementById('refundTxId').value;
      const gatewayReference = document.getElementById('refundGatewayRef').value;
      const gateway = document.getElementById('refundGateway').value;
      const amountNaira = parseFloat(document.getElementById('refundAmountNaira').value);
      const reason = document.getElementById('refundReason').value;
      const amountKobo = Math.round(amountNaira * 100);
      const idempotencyKey = `ui_ref_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

      try {
        const res = await fetch('/v1/refunds', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': idempotencyKey,
          },
          body: JSON.stringify({ originalTransactionId, gatewayReference, gateway, amountKobo, reason }),
        });

        const data = await res.json();
        const refundResult = document.getElementById('refundResult');
        refundResult.innerHTML = `<div class="code-block">${JSON.stringify(data, null, 2)}</div>`;
      } catch (err) {
        alert(`Refund failed: ${err.message}`);
      }
    });
  }
}

async function inspectAccount() {
  const accountId = document.getElementById('inspectAccountId').value.trim();
  if (!accountId) return alert('Please enter an Account UUID');

  try {
    const [balRes, entriesRes] = await Promise.all([
      fetch(`/v1/accounts/${accountId}/balance`),
      fetch(`/v1/accounts/${accountId}/entries`),
    ]);

    const balData = await balRes.json();
    const entriesData = await entriesRes.json();

    if (balRes.ok) {
      document.getElementById('accountSummary').style.display = 'block';
      const naira = (balData.balanceKobo / 100).toLocaleString('en-NG', { style: 'currency', currency: 'NGN' });
      document.getElementById('inspectBalance').textContent = naira;
      document.getElementById('inspectKobo').textContent = `${balData.balanceKobo.toLocaleString()} kobo`;
    }

    if (entriesRes.ok) {
      const tbody = document.getElementById('entriesTableBody');
      tbody.innerHTML = '';

      if (!entriesData.entries || entriesData.entries.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" style="text-align: center; color: var(--text-muted);">No entries found for this account.</td></tr>`;
        return;
      }

      entriesData.entries.forEach((e) => {
        const tr = document.createElement('tr');
        const dirBadge = e.direction === 'credit' ? '<span class="badge badge-credit">CREDIT</span>' : '<span class="badge badge-debit">DEBIT</span>';
        const amountNaira = (e.amountKobo / 100).toLocaleString('en-NG', { style: 'currency', currency: 'NGN' });

        tr.innerHTML = `
          <td><small class="code-block" style="padding: 2px 6px;">${e.id.substring(0, 8)}...</small></td>
          <td><small class="code-block" style="padding: 2px 6px;">${e.transactionId.substring(0, 8)}...</small></td>
          <td>${dirBadge}</td>
          <td><strong>${amountNaira}</strong> (${e.amountKobo} kobo)</td>
          <td>${new Date(e.createdAt).toLocaleString()}</td>
        `;
        tbody.appendChild(tr);
      });
    }
  } catch (err) {
    alert(`Account inspection failed: ${err.message}`);
  }
}

async function runReconciliationUI() {
  const date = document.getElementById('reconDate').value;
  const gateway = document.getElementById('reconGateway').value;

  if (!date) return alert('Select a date first');

  try {
    const res = await fetch(`/v1/reconciliation/${date}?gateway=${gateway}&force=true`);
    const data = await res.json();

    const reconResultContainer = document.getElementById('reconResultContainer');
    const reconJson = document.getElementById('reconJson');

    reconResultContainer.style.display = 'block';
    reconJson.textContent = JSON.stringify(data, null, 2);
  } catch (err) {
    alert(`Reconciliation failed: ${err.message}`);
  }
}
