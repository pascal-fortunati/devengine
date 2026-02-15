# 🚀 DevEngine

> **⚠️ Version Beta** - Ce projet est en développement actif et n'est pas encore disponible publiquement.

DevEngine est une application de bureau pour gérer facilement vos environnements de développement local avec Docker.

![DevEngine Dashboard](docs/screenshot.png)

## ✨ Fonctionnalités

- 🧙‍♂️ **Assistant d'installation** - Configuration guidée de Docker via WSL2 (pas besoin de Docker Desktop !)
  - Installation automatique de WSL2
  - Configuration d'Ubuntu dans WSL
  - Installation de Docker Engine dans WSL
  - Configuration du proxy Traefik
  - Génération de certificats SSL avec mkcert
- 📦 **Gestion de projets** - Organisez et lancez vos projets de développement
- 🐳 **Intégration Docker** - Gérez vos conteneurs Docker depuis une interface moderne
- ⚡ **Stacks rapides** - Démarrez rapidement des stacks préconfigurées :
  - LAMP Stack (Apache + MySQL + PHP)
  - LEMP Stack (Nginx + MariaDB + PHP)
  - Node.js + PostgreSQL + Redis
  - Stacks personnalisées
- 🔒 **Certificats SSL locaux** - Intégration mkcert pour HTTPS en développement
- 🌐 **Proxy automatique** - Traefik avec domaines personnalisés (ex: `mon-projet.devengine.dev`)

## 🛠️ Technologies

- **Frontend** : React + TypeScript + Vite + TailwindCSS
- **Backend** : Rust + Tauri 2
- **Package Manager** : Bun
- **Docker API** : Bollard

## 📋 Prérequis

- Windows 10/11 (support pour d'autres OS à venir)
- **Aucune installation préalable requise** - L'assistant configure tout pour vous

> 💡 **Pas besoin de Docker Desktop** - DevEngine installe et configure Docker Engine directement dans WSL2

## 🚧 Statut du projet

Ce projet est actuellement en **version 0.1.0 beta**. Les fonctionnalités sont en cours de développement et l'interface peut évoluer.

## 📝 Licence

Projet privé - Tous droits réservés

---

Développé avec ❤️ par Pascal