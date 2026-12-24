package config

import (
	"log"
	"os"

	"gorm.io/driver/postgres"
	"gorm.io/gorm"
)

// DB is the shared GORM database handle used by controllers and realtime.
var DB *gorm.DB

// ConnectDatabase opens the PostgreSQL connection using the DSN from the
// DATABASE_URL environment variable, falling back to DB_URL (the name
// already set on the go-backend deployment), then DIRECT_URL, then
// POSTGRES_URL, which some hosts set instead. It terminates the process
// with a clear message if no DSN is configured or the connection fails.
func ConnectDatabase() {
	dsn := os.Getenv("DATABASE_URL")
	if dsn == "" {
		dsn = os.Getenv("DB_URL")
	}
	if dsn == "" {
		dsn = os.Getenv("DIRECT_URL")
	}
	if dsn == "" {
		dsn = os.Getenv("POSTGRES_URL")
	}
	if dsn == "" {
		log.Fatal("DATABASE_URL environment variable is not set (DB_URL / DIRECT_URL / POSTGRES_URL also empty); cannot connect to database")
	}

	db, err := gorm.Open(postgres.Open(dsn), &gorm.Config{})
	if err != nil {
		log.Fatal("Failed to connect to database:", err)
	}

	DB = db
	log.Println("Database connected successfully!")
}
