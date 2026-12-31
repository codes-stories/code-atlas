package store

// Store holds cached items.
type Store struct {
	items map[string]string
}

// Load warms the cache for a port.
func Load(port int) string {
	return Helper(port)
}

// Helper formats a port key.
func Helper(port int) string {
	return "ready"
}

// Get reads a value from the store.
func (s *Store) Get(key string) (string, error) {
	v := s.items[key]
	return v, nil
}

// Put writes a value into the store.
func (s *Store) Put(key string, value string) error {
	s.items[key] = value
	return nil
}
