document.addEventListener('DOMContentLoaded', () => {
  const foodList = document.getElementById('foodList');
  const ingredientsDropdown = document.getElementById('recipeIngredients');
  const recipeResult = document.getElementById('recipeResult');

  const addFoodBtn = document.getElementById('addFoodBtn');
  const processReceiptBtn = document.getElementById('processReceiptBtn');
  const getRecipeBtn = document.getElementById('getRecipeBtn');
  const startVoiceBtn = document.getElementById('startVoiceBtn');
  const startScanBtn = document.getElementById('startScanBtn');
  const stopScanBtn = document.getElementById('stopScanBtn');
  const scanner = document.getElementById('scanner');
  const scanStatus = document.getElementById('scanStatus');

  const receiptUpload = document.getElementById('receiptUpload');
  const foodItemInput = document.getElementById('foodItem');
  const purchaseDateInput = document.getElementById('purchaseDate');

  let qrScanner = null;

  function fetchItems() {
    fetch('/items')
      .then(res => res.json())
      .then(items => {
        foodList.innerHTML = '';
        ingredientsDropdown.innerHTML = '';

        items.forEach(item => {
          const tr = document.createElement('tr');
          const status = (new Date(item.expiry_date) < new Date()) ? '❌ Expired' : '✅ Fresh';

          tr.innerHTML = `
            <td>${item.name}</td>
            <td>${item.purchase_date}</td>
            <td>${item.expiry_date}</td>
            <td>${status}</td>
            <td><button data-id="${item.id}" class="deleteBtn">🗑 Delete</button></td>
          `;
          foodList.appendChild(tr);

          const option = document.createElement('option');
          option.value = item.name;
          option.textContent = item.name;
          ingredientsDropdown.appendChild(option);

          checkExpiry(item);
        });
      });
  }

  function addProduct(name, type, purchaseDate = new Date().toISOString().split('T')[0]) {
    fetch('/add', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, type, purchase_date: purchaseDate })
    })
      .then(res => res.json())
      .then(data => {
        console.log(`Added ${name} - Expiry: ${data.expiry_date}`);
        fetchItems();
      })
      .catch(() => alert("Failed to add item."));
  }

  addFoodBtn.addEventListener('click', () => {
    const name = foodItemInput.value.trim();
    const purchaseDate = purchaseDateInput.value;
    if (!name || !purchaseDate) return alert('Please enter item and purchase date');
    addProduct(name, 'Manual', purchaseDate);
    foodItemInput.value = '';
  });

  processReceiptBtn.addEventListener('click', () => {
    const file = receiptUpload.files[0];
    if (!file) return alert('Please upload a receipt image');

    const formData = new FormData();
    formData.append('receipt', file);

    fetch('/receipt', { method: 'POST', body: formData })
      .then(res => res.json())
      .then(data => {
        if (data.extracted_items.length === 0) {
          alert("No items detected in the receipt.");
          return;
        }
        data.extracted_items.forEach(item => {
          addProduct(item, 'Receipt');
        });
      })
      .catch(() => alert('Failed to process receipt.'));
  });

  foodList.addEventListener('click', e => {
    if (e.target.classList.contains('deleteBtn')) {
      const id = e.target.dataset.id;
      fetch(`/delete/${id}`, { method: 'DELETE' })
        .then(() => fetchItems())
        .catch(() => alert('Failed to delete item.'));
    }
  });

  getRecipeBtn.addEventListener('click', () => {
    const selected = Array.from(ingredientsDropdown.selectedOptions).map(opt => opt.value);
    if (selected.length === 0) return alert("Select at least one ingredient");

    fetch('/recipes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ingredients: selected })
    })
      .then(res => res.json())
      .then(data => {
        recipeResult.textContent = data.suggestions.length
          ? `🍽 Suggested Recipes: ${data.suggestions.join(', ')}`
          : 'No recipes found.';
      })
      .catch(() => alert('Failed to fetch recipes.'));
  });

  function checkExpiry(item) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const expiry = new Date(item.expiry_date);
    if (expiry <= today) {
      alert(`⚠ ALERT: ${item.name} has expired!`);
    }
  }

  // Voice Command
  const recognition = new (window.SpeechRecognition || window.webkitSpeechRecognition)();
  recognition.lang = 'en-US';
  recognition.interimResults = false;
  recognition.maxAlternatives = 1;

  startVoiceBtn.addEventListener("click", () => {
    recognition.start();
    alert("Voice listening... Say 'Add [item name]'");
  });

  recognition.onresult = (e) => {
    const transcript = e.results[0][0].transcript.toLowerCase();
    console.log("Recognized:", transcript);

    if (transcript.includes("add")) {
      const itemName = transcript.split("add")[1]?.trim();
      if (itemName) {
        addProduct(itemName, "Voice");
        alert(`Added via voice: ${itemName}`);
      } else {
        alert("Couldn't detect item name. Please say: 'Add [item name]'");
      }
    } else {
      alert("Please say 'Add [item name]'");
    }
  };

  recognition.onerror = (e) => {
    console.error("Speech recognition error:", e.error);
    alert(`Voice recognition error: ${e.error}`);
  };

  // Barcode Scanner
  startScanBtn.addEventListener('click', () => {
    if (qrScanner) return;

    qrScanner = new Html5Qrcode('scanner');
    qrScanner.start(
      { facingMode: 'environment' },
      { fps: 10, qrbox: 250 },
      (decodedText) => {
        scanStatus.textContent = `Scanned: ${decodedText}`;
        qrScanner.stop().then(() => {
          qrScanner.clear();
          qrScanner = null;

          fetch(`https://world.openfoodfacts.org/api/v0/product/${decodedText}.json`)
            .then(res => res.json())
            .then(data => {
              if (data.status === 1) {
                const itemName = data.product.product_name || 'Unknown Product';
                addProduct(itemName, 'Barcode');
              } else {
                alert('Product not found in OpenFoodFacts.');
              }
            })
            .catch(() => alert('Failed to lookup barcode.'));
        }).catch(() => alert('Failed to stop scanner.'));
      },
      (error) => {
        console.log("Scanning error:", error);
      }
    ).catch(() => alert('Unable to access camera.'));
  });

  stopScanBtn.addEventListener('click', () => {
    if (qrScanner) {
      qrScanner.stop().then(() => {
        qrScanner.clear();
        qrScanner = null;
        scanStatus.textContent = "Scanner stopped.";
      }).catch(() => alert('Failed to stop scanner.'));
    }
  });

  fetchItems();
});
