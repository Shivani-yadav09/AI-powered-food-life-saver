from flask import Flask, request, jsonify, render_template
from flask_sqlalchemy import SQLAlchemy
from datetime import datetime, timedelta, date
from apscheduler.schedulers.background import BackgroundScheduler
import pytesseract
from PIL import Image
import requests
import os
import re
from dotenv import load_dotenv

pytesseract.pytesseract.tesseract_cmd = r'C:\Program Files\Tesseract-OCR\tesseract.exe'

app = Flask(__name__)
app.config['SQLALCHEMY_DATABASE_URI'] = 'sqlite:///database.db'
db = SQLAlchemy(app)
load_dotenv()

# Database Model
class Product(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(100))
    type = db.Column(db.String(50))
    purchase_date = db.Column(db.String(10))
    expiry_date = db.Column(db.String(10))
    alert_sent = db.Column(db.Boolean, default=False)

# Image to Text Function
def extract_text(image_path):
    img = Image.open(image_path)
    return pytesseract.image_to_string(img)

# Expiry Adjustment based on Temperature
def adjust_expiry_by_temperature(item_name, base_days):
    API_KEY = os.environ.get("OPENWEATHER_API_KEY")
    CITY = "Hyderabad"
    if not API_KEY:
        print("WARNING: OPENWEATHER_API_KEY not set. Temperature-based expiry skipped.")
        return base_days
    try:
        response = requests.get(
            f"https://api.openweathermap.org/data/2.5/weather?q={CITY}&appid={API_KEY}&units=metric",
            timeout=5
        )
        data = response.json()
        temp = data.get('main', {}).get('temp')
        if temp and item_name.lower() in ['banana', 'berries', 'tomatoes'] and temp > 30:
            return base_days - 2
    except Exception as e:
        print(f"Temperature fetch error: {e}")
    return base_days

# Predefined Recipe Suggestions
recipes = {
    ('milk', 'bread'): 'French Toast',
    ('eggs', 'cheese'): 'Cheese Omelette',
    ('tomatoes', 'onions'): 'Tomato Soup',
    ('chicken', 'rice'): 'Chicken Fried Rice',
    ('potatoes', 'cheese'): 'Cheesy Mashed Potatoes'
}

# Recipe Suggestion Logic
def suggest_recipe(selected):
    suggestions = []
    for ingredients, recipe in recipes.items():
        if all(item.lower() in selected for item in ingredients):
            suggestions.append(recipe)
    return suggestions

# Expiry Check Scheduler
def check_expiry():
    today = date.today()
    for item in Product.query.all():
        if datetime.strptime(item.expiry_date, '%Y-%m-%d').date() <= today and not item.alert_sent:
            print(f"ALERT: {item.name} expired on {item.expiry_date}")
            item.alert_sent = True
            db.session.commit()

scheduler = BackgroundScheduler()
scheduler.add_job(check_expiry, 'interval', hours=24)

# Routes
@app.route('/')
def home():
    return render_template('index.html')

@app.route('/add', methods=['POST'])
def add_product():
    data = request.json
    days = data.get('shelf_life', 7)
    adjusted = adjust_expiry_by_temperature(data['name'], days)
    exp_date = (datetime.strptime(data['purchase_date'], '%Y-%m-%d') + timedelta(days=adjusted)).strftime('%Y-%m-%d')
    p = Product(name=data['name'], type=data['type'], purchase_date=data['purchase_date'], expiry_date=exp_date)
    db.session.add(p)
    db.session.commit()
    return jsonify(message="Item added", expiry_date=exp_date, id=p.id)

@app.route('/receipt', methods=['POST'])
def upload_receipt():
    f = request.files['receipt']
    path = os.path.join('uploads', f.filename)
    f.save(path)
    text = extract_text(path)
    os.remove(path)

    lines = text.split('\n')
    item_lines = []

    for line in lines:
        clean = line.strip().lower()
        if clean and all(keyword not in clean for keyword in ['total', 'amount', 'price', 'subtotal', 'cash', 'change', 'thank', 'store', 'san diego', 'ca']):
            if any(char.isalpha() for char in clean):
                clean = re.sub(r'[\d\$\.\,\bpk]', '', clean).strip()
                if clean:
                    item_lines.append(clean)

    return jsonify(extracted_items=item_lines)

@app.route('/items')
def get_items():
    return jsonify([{
        'id': i.id,
        'name': i.name,
        'type': i.type,
        'purchase_date': i.purchase_date,
        'expiry_date': i.expiry_date
    } for i in Product.query.all()])

@app.route('/recipes', methods=['POST'])
def get_recipes():
    data = request.json
    selected = [item.lower() for item in data.get('ingredients', [])]
    suggestions = suggest_recipe(selected)
    return jsonify(suggestions=suggestions)

@app.route('/delete/<int:item_id>', methods=['DELETE'])
def delete_item(item_id):
    item = Product.query.get_or_404(item_id)
    db.session.delete(item)
    db.session.commit()
    return jsonify(message="Item deleted")

# Main Block
if __name__ == '__main__':
    os.makedirs('uploads', exist_ok=True)
    with app.app_context():
        db.create_all()
    if not app.debug or os.environ.get("WERKZEUG_RUN_MAIN") == "true":
        scheduler.start()
    app.run(debug=True)
