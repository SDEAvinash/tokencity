package ollama

import "context"

func withGen(ctx context.Context, g *gen) context.Context { return context.WithValue(ctx, genKey{}, g) }
