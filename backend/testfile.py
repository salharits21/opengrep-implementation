# app.py
from flask import Flask, request
import pickle
import yaml
import json

app = Flask(__name__)

# ✅ Contoh aman: menggunakan JSON
@app.route("/safe", methods=["POST"])
def safe_route():
    data = request.get_json()
    return json.dumps({"received": data})

# 🚨 Contoh berbahaya: pickle.load
@app.route("/bad1", methods=["POST"])
def bad_pickle_load():
    file = request.files["file"]
    obj = pickle.load(file)  # Insecure
    return str(obj)

# 🚨 Contoh berbahaya: pickle.loads
@app.route("/bad2", methods=["POST"])
def bad_pickle_loads():
    data = request.data
    obj = pickle.loads(data)  # Insecure
    return str(obj)

# 🚨 Contoh berbahaya: yaml.load
@app.route("/bad3", methods=["POST"])
def bad_yaml_load():
    data = request.data.decode("utf-8")
    obj = yaml.load(data)  # Insecure
    return str(obj)

# ✅ Contoh aman: yaml.safe_load
@app.route("/safe2", methods=["POST"])
def safe_yaml_load():
    data = request.data.decode("utf-8")
    obj = yaml.safe_load(data)
    return str(obj)

if __name__ == "__main__":
    app.run(debug=True)
